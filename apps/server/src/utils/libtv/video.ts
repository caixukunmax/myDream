import { measureLibTv, trackLibTv } from "./balance";
import { randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import type { Provider, ProviderTaskData, ProviderTools } from "@toonflow/providers";
import { z } from "zod";
import { assertTarget, bindProject, libtvProjectId, projectStatus } from "./project";
import { collect, readOutput, resultArtifact, resultNode, taskState, trustedUrl } from "./output";
import { validateTool, withLibTvConnection, type LibTvConnection } from "./mcp";
import { alternatives, designId, imageLimit, modelContract, selectedModel } from "./videoCatalog";

type Generate = ProviderTools["libtvMcp"]["generate"];
type Kind = Parameters<Generate>[0];
type Input = NonNullable<Parameters<Generate>[1]["images"]>[number];
type Assets = Awaited<ReturnType<Generate>>;
type Request = Parameters<NonNullable<Provider["generateImage"]>>[0] & Parameters<NonNullable<Provider["generateVideo"]>>[0]
  & Parameters<NonNullable<Provider["generateAudio"]>>[0] & { referenceOrder?: { type: string; index?: number }[] };
const receipt = z.strictObject({
  project: libtvProjectId, key: z.uuid(), type: z.enum(["image", "video", "audio"]).default("video"),
  resourceId: z.string().min(1).max(256).optional(),
  taskId: z.string().min(1).max(256).optional(), node: z.string().min(1).max(256).optional(),
});
type Receipt = z.infer<typeof receipt>;
type Data = Record<string, any>;

export async function resumeMcp(data: ProviderTaskData, signal?: AbortSignal) {
  const job = receipt.parse(data);
  return trackLibTv(() => withLibTvConnection(connection => collect(connection, job, signal), signal));
}

const extensions: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "video/mp4": "mp4", "video/webm": "webm",
  "video/quicktime": "mov", "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/wav": "wav", "audio/x-wav": "wav",
  "audio/flac": "flac", "audio/mp4": "m4a", "audio/ogg": "ogg",
};
function localFile(input: Input, type: Kind) {
  const ext = extensions[input.mimeType ?? ""];
  if (input.type === "url" || !input.mimeType.startsWith(type + "/") || !ext || !input.data.length) {
    throw new Error("LibTV 不支持该参考素材的文件格式，请使用本地图片、视频或音频");
  }
  return { input, type, name: randomUUID() + "." + ext };
}

async function upload(connection: LibTvConnection, file: ReturnType<typeof localFile>, projectId: string, signal?: AbortSignal) {
  const { input, type, name } = file;
  const bytes = input.type === "base64" ? Buffer.from(input.data, "base64") : Buffer.from(input.data);
  const partSize = 5242880;
  const ticket = await connection.call("upload_ticket", { file_name: name, file_size: bytes.length, part_size: partSize, projectId });
  const info = ticket.data ?? ticket;
  const parts = info.parts ?? info.part_urls ?? info.upload_urls ?? info.urls;
  const size = info.part_size ?? partSize;
  if (!Number.isSafeInteger(size) || size < partSize || !Array.isArray(parts) || parts.length !== Math.ceil(bytes.length / size)
    || !info.path || !info.upload_id) throw new Error("LibTV 未返回完整的分片上传凭证");
  const complete = { path: info.path, upload_id: info.upload_id };
  validateTool(connection.schemas, "upload_complete", complete);
  for (const [index, part] of parts.entries()) {
    const url = trustedUrl(typeof part === "string" ? part : part?.url ?? part?.upload_url ?? part?.signed_url);
    if (!url || Number(part?.part_number ?? url.searchParams.get("partNumber") ?? index + 1) !== index + 1) throw new Error("LibTV 分片上传地址异常");
    // 签名只允许原始字节，不能附加 Content-Type 或其他业务请求头。
    const response = await fetch(url, { method: "PUT", redirect: "error", body: bytes.subarray(index * size, (index + 1) * size),
      signal: AbortSignal.any([AbortSignal.timeout(120000), ...(signal ? [signal] : [])]) }).catch(() => {
        signal?.throwIfAborted();
        throw new Error("LibTV 分片上传未完成");
      });
    await response.body?.cancel();
    if (!response.ok) throw new Error("LibTV 分片上传失败，HTTP " + response.status);
  }
  const result = await connection.call("upload_complete", complete);
  const fileRef = (result.data ?? result).file_ref;
  if (typeof fileRef !== "string" || !fileRef) throw new Error("LibTV 未返回文件凭证");
  const attach = { projectId, fileRef, mediaType: type, name, idempotencyKey: randomUUID() };
  for (let attempt = 0; attempt < 20; attempt++) {
    const response = await connection.call("upload_media", attach);
    const data = response.data ?? response;
    if (data.projectId && data.projectId !== projectId) throw new Error("LibTV 素材项目不匹配");
    if (taskState(response) !== "running") {
      const node = resultNode(data, resultArtifact(data, type));
      if (node) return node;
      break;
    }
    await setTimeout(3000, undefined, { signal });
  }
  throw new Error("LibTV 素材审核或挂载尚未完成，未提交生成");
}

function controls(type: Kind, request: Request, fields: Data[], music: boolean) {
  for (const p of fields) {
    const params: Data = {};
    const set = (keys: string[], value: unknown) => {
      if (value == null || value === "") return true;
      const key = keys.find(name => p[name]);
      if (!key) return false;
      const spec = p[key];
      const actual = spec.enum?.find((option: unknown) => String(option) === String(value)) ?? value;
      if ((spec.enum && !spec.enum.includes(actual)) || (spec.const != null && actual !== spec.const)
        || (typeof actual === "number" && (actual < spec.minimum || actual > spec.maximum))) return false;
      params[key] = actual;
      return true;
    };
    if ((type === "image" || p.count) && !set(["count"], 1)) continue;
    if (type === "video") {
      if (!set(["duration"], request.duration) || !set(["resolution", "resolution_txt", "quality", "quality_4k"], request.resolution)) continue;
      if (request.generateAudio != null && !set(["enableSound"], request.generateAudio ? "on" : "off")) continue;
    }
    if (type === "image" && request.size !== "auto" && !set(["resolution", "quality"], request.size)) continue;
    if (type !== "audio" && (p.ratio || p.ratio_auto || p.ratio_t2v) && !set(["ratio", "ratio_auto", "ratio_t2v"], request.ratio)) continue;
    if (type === "audio") {
      if (music && !set(["instrumental"], 1)) continue;
      if (p.force_instrumental) params.force_instrumental = 0;
      if (!set(["language"], request.language === "zh-CN" ? "zh" : request.language)) continue;
    }
    return params;
  }
  throw new Error("当前 LibTV 模型或参考模式不支持这组参数，请调整后重试");
}

function videoMode(request: Request, model: Provider["models"][number]) {
  const { images = [], videos = [], audios = [], firstFrame, lastFrame } = request;
  const mode = request.mode ?? (firstFrame || images.length ? "singleImage" : "text");
  if (!model.mode?.some(item => JSON.stringify(item) === JSON.stringify(mode))) throw new Error("请重新选择 LibTV 视频模式");
  const count = images.length + videos.length + audios.length;
  if (Array.isArray(mode)) {
    const limit = (kind: Kind) => Number(mode.find(value => value.startsWith(kind + "Reference:"))?.split(":")[1] ?? 0);
    const max = model.videoModeOptions?.find(item => JSON.stringify(item.mode) === JSON.stringify(mode))?.maxReferences;
    if (!count || firstFrame || lastFrame || (max && count > max) || images.length > limit("image") || videos.length > limit("video")
      || audios.length > limit("audio")) throw new Error("请按所选模型的全能参考限制调整素材");
    return "reference";
  }
  if (mode === "text" && !count && !firstFrame && !lastFrame) return "generate";
  if (mode === "singleImage" && !lastFrame && !videos.length && !audios.length && images.length + Number(!!firstFrame) === 1) return "generate";
  if (mode === "startEndRequired" && firstFrame && lastFrame && !count) return "interpolate";
  throw new Error("生成模式与所选素材不符");
}

async function prepare(connection: LibTvConnection, type: Kind, key: string, request: Request) {
  const model = await selectedModel(connection.clientId, type, request.model);
  const prompt = (type === "audio" ? request.text : request.prompt)?.trim();
  if (!prompt) throw new Error("请输入生成内容");
  const { images = [], videos = [], audios = [], firstFrame, lastFrame } = request;
  const base = (projectId: string) => ({ projectId, idempotencyKey: key });
  if (type === "audio" && (images.length || audios.length)) throw new Error("当前 LibTV 音频仅支持文本输入");
  if (type === "audio" && model.id === designId) return { tool: "design_voice", args: (_ids: string[], project: string) => ({ ...base(project), prompt }), files: [] };
  const contract = await modelContract(connection, model.id, type);
  if (contract.promptSchema?.maxLength && prompt.length > contract.promptSchema.maxLength) {
    throw new Error("所选模型最多接受 " + contract.promptSchema.maxLength + " 个字符");
  }
  if (type === "audio" && (request.voice || model.voices?.length)) {
    const voiceId = request.voice;
    if (!voiceId || !model.voices?.some(voice => voice.voice === voiceId)) throw new Error("请先选择与模型兼容的系统音色");
    return { tool: "synthesize_speech", args: (_ids: string[], project: string) => ({ ...base(project), model: contract.model, text: prompt, voiceId }), files: [] };
  }
  if (type === "image" && (images.length > imageLimit(model.id) || !model.mode?.includes(images.length ? "singleImage" : "text"))) {
    throw new Error(`请按所选模型调整参考图，最多 ${imageLimit(model.id)} 张`);
  }
  const intent = type === "video" ? videoMode(request, model) : "generate";
  const frame = type === "video" && (!!firstFrame || (intent === "generate" && images.length === 1));
  const schema = frame ? contract.frameInputSchemas?.[intent]?.properties?.params : contract.parameterSchemas[intent];
  const params = controls(type, request, alternatives(schema), model.audioPurpose === "music");
  const input = { model: contract.model, prompt, params };
  const files = [
    ...[...(firstFrame ? [firstFrame] : []), ...(lastFrame ? [lastFrame] : []), ...images].map(item => localFile(item, "image")),
    ...videos.map(item => localFile(item, "video")), ...audios.map(item => localFile(item, "audio")),
  ];
  if (!files.length) {
    const text = prompt.replace(/\{\{ref (\d+)\}\}/g, "参考 $1");
    return { tool: "generation_submit", files, args: (_ids: string[], project: string) => ({
      project_id: project, idempotency_key: key, kind: type, request: { ...input, prompt: text },
    }) };
  }
  const node = { ...input, name: "myDream-" + key, run: true };
  const args = (ids: string[], project: string) => {
    const imageIds = ids.slice(0, images.length);
    const videoIds = ids.slice(images.length, images.length + videos.length);
    const audioIds = ids.slice(images.length + videos.length);
    const text = prompt.replace(/\{\{ref (\d+)\}\}/g, (tag, number) => {
      const ref = request.referenceOrder?.[Number(number) - 1];
      if (ref?.type === "text") return "参考 " + number;
      const index = ref?.index ?? Number(number) - 1;
      const id = ref?.type === "firstFrame" ? ids[0] : ref?.type === "lastFrame" ? ids[1]
        : ref?.type === "video" ? videoIds[index] : ref?.type === "audio" ? audioIds[index] : imageIds[index];
      if (!id) throw new Error("无法对应 LibTV 素材引用 " + tag);
      return "{{Node " + id + "}}";
    });
    const common = { ...base(project), ...node, prompt: text };
    if (type === "image") return { ...common, nodeType: "image", left: ids };
    if (frame) return { ...common, intent, startFrameNode: ids[0], ...(lastFrame ? { endFrameNode: ids[1] } : {}) };
    return { ...common, intent, referenceImageNodes: imageIds, referenceVideoNodes: videoIds, referenceAudioNodes: audioIds };
  };
  return { tool: type === "image" ? "create_node" : "generate_video", files, args };
}

export async function generateMcp(type: Kind, request: Parameters<Generate>[1], directory: string | undefined, save?: (data: ProviderTaskData) => Promise<void>, signal?: AbortSignal): Promise<Assets> {
  if (!directory) throw new Error("请先打开本地项目，再使用 LibTV MCP 生成");
  if (!save) throw new Error("LibTV 生成需要可复查的持久任务");
  const initial = projectStatus(directory);
  const key = randomUUID();
  return withLibTvConnection(async connection => {
    const { tool, files, args } = await prepare(connection, type, key, request as Request);
    // 新项目尚无 ID，先用同格式的请求 UUID 做本地校验，确认模型和素材参数可用后再创建。
    const candidate = initial.manual || initial.auto || key;
    validateTool(connection.schemas, tool, args(files.map(file => file.name), candidate));
    validateTool(connection.schemas, "target_project", { projectId: candidate, openInBrowser: false });
    if (!connection.schemas.get("task_status")?.properties?.task_id) throw new Error("LibTV 当前无法复查任务");
    signal?.throwIfAborted();
    const { project, identity } = await bindProject(connection, directory, initial.manual);
    const job: Receipt = { project, key, type };
    const ids: string[] = [];
    for (const file of files) {
      assertTarget(directory, project);
      ids.push(await upload(connection, file, project, signal));
    }
    assertTarget(directory, project);
    const payload = args(ids, project);
    validateTool(connection.schemas, tool, payload);
    signal?.throwIfAborted();
    return measureLibTv(identity, async () => {
      const doctor = await connection.call("doctor", {}, 4500);
      return (doctor.data ?? doctor).identity;
    }, signal, async () => {
      signal?.throwIfAborted();
      assertTarget(directory, project);
      // 未确认是否接单时保留原凭据，不重发生成，也不切到 CLI。
      await save({ ...job });
      assertTarget(directory, project);
      const result = await connection.call(tool, payload, 1200000);
      const data = result.data ?? result;
      const task = [data.task_id, data.task?.task_id, data.result?.task_id, data.generation?.task_id,
        data.generationTaskId, data.generation_task_id, data.taskId, data.task?.taskId, data.task?.id, data.generation?.taskId, data.result?.taskId].find(id => typeof id === "string" && id && !id.startsWith("cop_"));
      const artifact = resultArtifact(data, type);
      const node = resultNode(data, artifact);
      const resource = artifact?.resource_id ?? artifact?.resourceId;
      if (task) job.taskId = task;
      if (node) job.node = node;
      if (resource != null && String(resource)) job.resourceId = String(resource);
      if (job.taskId || job.node) await save(receipt.parse(job));
      return await readOutput(connection, job, result) ?? await collect(connection, job, signal);
    });
  }, signal);
}

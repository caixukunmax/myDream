import { randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import type { ProviderTaskData, ProviderTools } from "@toonflow/providers";
import { z } from "zod";
import conf from "@/utils/conf";
import { validateTool, withVideoConnection, type VideoConnection } from "./mcp";
import { argument, catalogReady, projectField, videoContract, videoModel, videoTools } from "./videoCatalog";

type Generate = ProviderTools["libtvMcp"]["generateVideo"];
type Request = Parameters<Generate>[0];
type Assets = Awaited<ReturnType<Generate>>;
const receipt = z.strictObject({ project: z.uuid(), key: z.uuid(), taskId: z.string().min(1).max(256).optional() });
type Receipt = z.infer<typeof receipt>;

function target(connection: VideoConnection, tool: string, project: string) {
  const field = projectField(connection, tool);
  return field ? { [field]: project } : {};
}

async function bindProject(connection: VideoConnection, project: string) {
  const doctor = await connection.call("doctor", {});
  const state = doctor.data ?? doctor;
  if (state.ok === false || state.ready === false || state.authenticated === false) throw new Error("LibTV 当前连接未就绪");
  const field = projectField(connection, "target_project");
  if (!field) throw new Error("LibTV 未提供目标项目参数");
  const result = await connection.call("target_project", { [field]: project });
  const data = result.data ?? result;
  const actual = data.projectId ?? data.project_id ?? data.projectUuid ?? data.project?.id ?? data.project?.projectId;
  if (typeof actual !== "string" || actual.toLowerCase() !== project.toLowerCase()) throw new Error("未能核实 LibTV 目标项目，操作已停止");
}

function readVideo(result: Record<string, any>): Assets | undefined {
  const data = result.data ?? result;
  const status = String(data.status ?? data.state ?? "").toLowerCase();
  if (/^(failed|error|rejected|cancelled|canceled)$/.test(status)) {
    throw Object.assign(new Error("LibTV 视频任务已失败或取消，请到目标项目检查"), { code: "MEDIA_TASK_FAILED" });
  }
  if (/^(queued|running|pending|processing|submitted|generating|in_progress)$/i.test(status)) return;
  const output = data.result ?? data.output ?? data.node?.data ?? data;
  const files = [output.videoUrl, output.video_url, output.originalUrl, output.url, output.videos, output.outputs, output.media, output.assets, output.results?.at?.(-1)].flat();
  for (const file of files) {
    const url = typeof file === "string" ? file : file?.url;
    if (typeof url !== "string" || !URL.canParse(url)) continue;
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.port ||
        !/\.(liblib\.cloud|liblib\.tv|libtv\.com|liblibai\.com|aliyuncs\.com|volces\.com|myqcloud\.com)$/i.test(parsed.hostname)) continue;
    if (file?.type && !String(file.type).startsWith("video")) continue;
    if (/\.(png|jpe?g|webp|gif|wav|mp3)$/i.test(parsed.pathname)) continue;
    return [{ type: "url", mediaType: "video", url }];
  }
}

async function videoOutput(connection: VideoConnection, job: Receipt, result: Record<string, any>) {
  const assets = readVideo(result);
  if (assets) return assets;
  const data = result.data ?? result;
  if (!/^(completed|success|succeeded|finished|done)$/i.test(String(data.status ?? data.state ?? "done"))) return;
  const output = data.result ?? data.output ?? data;
  const id = output.nodeId ?? output.node_id ?? output.node?.id ?? data.nodeId ?? data.node_id;
  const field = argument(connection, "read_node", "nodeId", "node_id", "node");
  if (!field || typeof id !== "string" || !id) return;
  const args = { ...target(connection, "read_node", job.project), [field]: id };
  return readVideo(await connection.call("read_node", args));
}

function statusArgs(connection: VideoConnection, job: Receipt) {
  const args: Record<string, unknown> = target(connection, "task_status", job.project);
  const id = argument(connection, "task_status", "task_id", "taskId");
  if (job.taskId && id) args[id] = job.taskId;
  else if (argument(connection, "task_status", "idempotency_key")) args.idempotency_key = job.key;
  else throw new Error("请到 LibTV 项目核对本次任务，不会重新提交");
  return args;
}

async function collect(connection: VideoConnection, job: Receipt, signal?: AbortSignal): Promise<Assets> {
  const args = statusArgs(connection, job);
  for (let attempt = 0; attempt < 100; attempt++) {
    const result = await connection.call("task_status", args);
    const assets = await videoOutput(connection, job, result);
    if (assets) return assets;
    const data = result.data ?? result;
    if (!/^(queued|running|pending|processing|submitted|generating|in_progress)$/i.test(String(data.status ?? data.state))) break;
    await setTimeout(Math.min(3000 + attempt * 1000, 15000), undefined, { signal });
  }
  throw new Error("LibTV 尚未返回可下载的视频，请稍后复查原任务");
}

export async function resumeVideo(data: ProviderTaskData, signal?: AbortSignal) {
  const job = receipt.parse(data);
  return withVideoConnection(async connection => {
    await bindProject(connection, job.project);
    return collect(connection, job, signal);
  }, signal);
}

export async function generateVideo(request: Request, save?: (value: ProviderTaskData) => Promise<void>, signal?: AbortSignal): Promise<Assets> {
  const project = z.uuid().safeParse(conf.get("settings", {}).libtvMcpProjectId);
  if (!project.success) throw new Error("请先设置 LibTV MCP 目标项目");
  if (!save) throw new Error("LibTV 视频需要可复查的持久任务");
  const images = [...(request.images ?? [])];
  if (request.firstFrame) images.unshift(request.firstFrame);
  if (request.lastFrame || request.videos?.length || request.audios?.length || images.length > 1) throw new Error("当前 LibTV MCP 仅接受文字或单张首帧");
  const mode = images.length ? "singleImage" : "text";
  if (request.mode && request.mode !== mode) throw new Error("生成模式与所选素材不符");
  const prompt = request.prompt.replace(/\{\{ref (\d+)\}\}/g, (tag, number) => {
    const ref = request.referenceOrder?.[Number(number) - 1];
    if (ref?.type === "text") return "参考 " + number;
    if (images.length && (ref?.type === "firstFrame" || (ref?.type === "image" && ref.index === 0))) return tag;
    throw new Error("LibTV 无法对应素材引用 " + tag);
  });
  return withVideoConnection(async connection => {
    if (!await catalogReady(connection.clientId, request.model)) throw new Error("请先同步当前 LibTV 账号的模型并重新选择");
    const { schema, upload, textTool } = videoTools(connection);
    const tool = images.length ? "generate_video" : textTool;
    const contract = await videoContract(connection, request.model);
    const model = videoModel(request.model, request.model, contract, upload);
    const map = model?.durationResolutionMap?.[0];
    if (!model?.mode?.includes(mode) || !map || !map.duration.includes(request.duration!) || !map.resolution.includes(request.resolution!)) {
      throw new Error("模型模式、时长或分辨率已变化，请重新同步视频模型");
    }
    const params: Record<string, unknown> = { duration: request.duration, resolution: request.resolution };
    if (request.ratio && map.ratio?.length && (!images.length || contract.parameterSchemas.ratio)) {
      if (!map.ratio.includes(request.ratio)) throw new Error("当前视频模型不支持所选比例");
      params[contract.parameterSchemas.ratio ? "ratio" : "ratio_t2v"] = request.ratio;
    }
    if (model.audio === "optional" && request.generateAudio != null) params.enableSound = request.generateAudio ? "on" : "off";
    const job: Receipt = { project: project.data, key: randomUUID() };
    const input = { model: contract.model, prompt, params };
    const args: Record<string, unknown> = { ...target(connection, tool, job.project), idempotency_key: job.key,
      ...(tool === "generation_submit" ? { request: input } : input) };
    if (tool === "generate_video" && schema.run) args.run = true;
    if (tool === "generate_video" && schema.intent) {
      const intent = schema.intent.enum?.find((value: unknown) => typeof value === "string" && (images.length
        ? /^(?:single)?image[_-]?(?:to|2)[_-]?video$|^first[_-]?frame$|^i2v$/i.test(value)
        : /^text[_-]?(?:to|2)[_-]?video$|^t2v$/i.test(value)));
      if (intent) args.intent = intent;
      else if (schema.intent.enum) throw new Error("当前 LibTV 视频工具未声明所选生成模式");
    }
    validateTool(connection.schemas, "task_status", statusArgs(connection, job));
    validateTool(connection.schemas, tool, images.length ? { ...args, startFrameNode: job.key } : args);
    await bindProject(connection, job.project);
    if (images[0]) {
      if (!upload) throw new Error("当前 LibTV 视频工具不支持首帧");
      args.startFrameNode = await uploadFrame(connection, images[0], job.project, signal);
      args.prompt = prompt.replace(/\{\{ref \d+\}\}/g, () => "{{Node " + args.startFrameNode + "}}");
    }
    validateTool(connection.schemas, tool, args);
    signal?.throwIfAborted();
    // 先持久化幂等键。中断、超时或下载失败只复查，不切换到 CLI。
    await save({ ...job });
    const result = await connection.call(tool, args, 1200000);
    const data = result.data ?? result;
    const taskId = data.task_id ?? data.taskId;
    if (typeof taskId === "string" && taskId) {
      job.taskId = taskId;
      await save(receipt.parse(job));
    }
    return await videoOutput(connection, job, result) ?? await collect(connection, job, signal);
  }, signal);
}

async function uploadFrame(connection: VideoConnection, image: NonNullable<Request["images"]>[number], project: string, signal?: AbortSignal) {
  const ext = new Map([["image/jpeg", "jpg"], ["image/png", "png"], ["image/webp", "webp"]]).get(image.mimeType ?? "");
  if (image.type !== "base64" || !ext) throw new Error("首帧仅支持本地 JPEG、PNG 或 WebP 文件");
  const bytes = Buffer.from(image.data, "base64");
  const name = randomUUID() + "." + ext;
  const ticket = await connection.call("upload_ticket", { file_name: name, mime_type: image.mimeType, size: bytes.length });
  const upload = ticket.data ?? ticket;
  const url = new URL(upload.upload_url ?? upload.uploadUrl);
  if (url.protocol !== "https:" || !/\.(liblib\.cloud|liblib\.tv|libtv\.com|aliyuncs\.com|volces\.com|myqcloud\.com)$/i.test(url.hostname)
    || url.username || url.password || (upload.method ?? "PUT") !== "PUT") throw new Error("LibTV 上传方式暂不支持");
  const response = await fetch(url, { method: "PUT", redirect: "error", body: bytes, headers: { "Content-Type": image.mimeType }, signal: AbortSignal.any([AbortSignal.timeout(120000), ...(signal ? [signal] : [])]) });
  await response.body?.cancel();
  if (!response.ok) throw new Error("LibTV 首帧上传失败");
  const complete = await connection.call("upload_complete", { ticket_id: upload.ticket_id ?? upload.ticketId });
  const file = complete.data ?? complete;
  const media = await connection.call("upload_media", { ...target(connection, "upload_media", project), url: file.url, type: "image", name });
  const node = media.data ?? media;
  const id = node.nodeId ?? node.node_id ?? node.nodeKey;
  if (typeof id !== "string" || !id) throw new Error("未取得 LibTV 首帧节点 ID");
  return id;
}

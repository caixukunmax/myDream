import { setTimeout } from "node:timers/promises";
import type { ProviderTools } from "@toonflow/providers";
import { withConsumption } from "@/utils/media/consumption";
import type { LibTvConnection } from "./mcp";

type Data = Record<string, any>;
type Generate = ProviderTools["libtvMcp"]["generate"];
type Kind = Parameters<Generate>[0];
type Assets = Awaited<ReturnType<Generate>>;
type OutputTask = { project: string; type: Kind; taskId?: string; node?: string; resourceId?: string };
const formats = {
  image: ["png", "jpg", "jpeg", "webp", "gif", "avif"],
  audio: ["mp3", "wav", "ogg", "flac", "m4a", "opus", "aac", "pcm", "webm"],
  video: ["mp4", "webm", "mov", "ogv"],
};

export function trustedUrl(value: unknown) {
  if (typeof value !== "string" || !URL.canParse(value)) return;
  const url = new URL(value);
  if (url.protocol === "https:" && !url.username && !url.password && !url.port &&
    /(?:^libtv-res\.liblib\.art|\.(liblib\.cloud|liblib\.tv|libtv\.com|liblibai\.com|aliyuncs\.com|volces\.com|myqcloud\.com))$/i.test(url.hostname)) return url;
}

export function outputUrl(output: any, type: Kind, depth = 0): string | undefined {
  if (!output || depth > 6) return;
  if (typeof output === "string") {
    const url = trustedUrl(output);
    if (!url) return;
    const ext = url.pathname.split(".").at(-1)?.toLowerCase() ?? "";
    if (Object.values(formats).some(list => list.includes(ext)) && !formats[type].includes(ext)) return;
    return output;
  }
  if (typeof output !== "object") return;
  const kind = output.mediaType ?? output.media_type ?? output.kind ?? output.type;
  if (typeof kind === "string" && (Object.hasOwn(formats, kind) || ["poster", "cover", "thumbnail"].includes(kind)) && kind !== type) return;
  const mime = output.mimeType ?? output.mime_type;
  if (typeof mime === "string" && /^(image|video|audio)\//i.test(mime) && !mime.toLowerCase().startsWith(type + "/")) return;
  const values = Array.isArray(output) ? output : [
    output[type + "Url"], output[type + "_url"], output[type + "Urls"], output[type + "_urls"], output[type + "s"], output[type],
    output.originalUrl, output.original_url, output.downloadUrl, output.output_urls, output.result_urls, output.media_urls,
    output.download_url, output.mediaUrl, output.media_url, output.output_url, output.resultUrl, output.result_url,
    output.url, output.urls, output.outputs, output.output, output.result, output.results, output.media, output.assets, output.files, output.data,
  ];
  for (const item of values) {
    const value = outputUrl(item, type, depth + 1);
    if (value) return value;
  }
}

// 按资源编号对齐 URL。同一个节点可保存多个输出，资源不匹配时不能回退到第一条。
function boundUrl(content: Record<string, any>, type: Kind, resourceId?: string): string | undefined {
  const ids = content.resourceIds ?? content.identity?.resourceIds;
  if (!resourceId) return outputUrl(content, type);
  if (!Array.isArray(ids) || !ids.length) return;
  const index = ids.findIndex(id => String(id) === resourceId);
  if (index < 0) throw new Error("LibTV 节点当前素材与原任务不一致，请在云端查看原结果");
  for (const urls of [content[type + "Urls"], content.originalUrl, content.url, content.urls]) {
    if (!Array.isArray(urls) || urls.length !== ids.length) continue;
    const url = outputUrl(urls[index], type);
    if (url) return url;
  }
  if (ids.length === 1) return outputUrl(content, type);
}

export function taskState(result: Data) {
  const data = result.data ?? result;
  const states = [data.outcome, data.task?.outcome, data.task?.status, data.task_status, data.status, data.state,
    result.outcome, result.status, result.state].map(value => String(value ?? "").toLowerCase());
  const failure = states.find(value => /^(failed|failure|error|rejected|cancelled|canceled|blocked|expired)$/.test(value));
  if (failure) {
    const reason = data.error?.message ?? data.error_message ?? data.task?.error?.message ?? data.failedReason ?? data.error;
    const detail = typeof reason === "string" && !/https?:|token|authorization|bearer/i.test(reason) ? reason.trim().slice(0, 180) : "";
    const label = failure.startsWith("cancel") ? "已取消" : failure === "expired" ? "已过期" : "生成失败";
    throw Object.assign(new Error("LibTV 云端任务" + label + (detail ? "：" + detail : "，请到目标项目查看详情")), { code: "MEDIA_TASK_FAILED" });
  }
  if (states.some(value => /^(succeeded|success|completed|done)$/.test(value))) return "success";
  if (states.some(value => /^(queued|running|pending|processing|submitted|generating|in_progress|accepted|waiting|created|reviewing)$/.test(value))) return "running";
  return "unknown";
}

function checkNode(data: Data, project: string, node: string, type: Kind) {
  const actual = data.nodeId ?? data.node?.id ?? data.media?.nodeId;
  const kind = data.node?.type ?? data.media?.kind;
  const normalize = (id: string) => id.replaceAll("-", "").toLowerCase();
  if ((data.projectId && normalize(String(data.projectId)) !== normalize(project)) || (actual && actual !== node)
    || (kind && ["image", "video", "audio"].includes(kind) && kind !== type)) {
    throw new Error("LibTV 返回的项目、节点或媒体类型与原任务不一致，已停止下载");
  }
}

type NodeOutput = { project: string; node: string; type: Kind; resourceId?: string; canvasTaskId?: string };

async function readNodeOutput(connection: LibTvConnection, target: NodeOutput) {
  const { project, node, type, resourceId, canvasTaskId } = target;
  const args = { node, projectId: project };
  if (connection.schemas.has("read_node")) {
    const response = await connection.call("read_node", args);
    const current = response.data ?? response;
    checkNode(current, project, node, type);
    const content = current.node?.data ?? current.node ?? current;
    if (taskState(current) === "running" || content.taskInfo?.loading === true) return;
    if (canvasTaskId && !resourceId) {
      const actual = content.taskInfo?.taskId ?? content.audioGeneration?.taskId;
      if (String(actual ?? "") !== canvasTaskId) throw new Error("LibTV 画布节点的任务已变化，无法确认原结果");
    }
    const url = boundUrl(content, type, resourceId);
    if (url) return { url, taskInfo: content.taskInfo };
    // 仅有任务编号时，不能用未注明任务的媒体列表代替原节点结果。
    if (canvasTaskId && !resourceId) return;
  } else if (canvasTaskId && !resourceId) return;

  // 部分节点只挂载了资源，查询正式媒体列表，不取封面、预览帧或输入素材。
  if (connection.schemas.has("inspect_media")) {
    const response = await connection.call("inspect_media", args);
    const current = response.data ?? response;
    checkNode(current, project, node, type);
    if (current.media) return { url: boundUrl(current.media, type, resourceId), taskInfo: undefined };
  }
}

// task_status 可能只在 artifacts 中给出节点，result 本身是展示用的文本或卡片。
export function resultArtifact(data: Data, type: Kind) {
  const artifacts = data.artifacts ?? data.task?.artifacts ?? data.result?.artifacts ?? data.task?.result?.artifacts;
  if (!Array.isArray(artifacts)) return;
  return artifacts.find((item): item is Data => (item?.kind ?? item?.mediaType ?? item?.media_type) === type);
}

export function resultNode(data: Data, artifact?: Data) {
  const output = data.task?.result ?? data.task?.output ?? data.result ?? data.output;
  const node = artifact?.node_key ?? artifact?.nodeKey ?? artifact?.node_id ?? artifact?.nodeId
    ?? output?.node_key ?? output?.nodeKey ?? output?.nodeId ?? output?.node_id ?? output?.node?.id
    ?? data.node_key ?? data.nodeKey ?? data.nodeId ?? data.node_id ?? data.node?.id;
  return typeof node === "string" && node ? node : undefined;
}

export async function readOutput(connection: LibTvConnection, job: OutputTask, result: Data): Promise<Assets | undefined> {
  const data = result.data ?? result;
  if (taskState(result) === "running") return;
  const output = data.task?.result ?? data.task?.output ?? data.result ?? data.output ?? data;
  const artifact = resultArtifact(data, job.type);
  const node = resultNode(data, artifact) ?? job.node;
  const resource = artifact?.resource_id ?? artifact?.resourceId ?? job.resourceId;
  const resourceId = resource == null ? undefined : String(resource);
  let url = outputUrl(artifact, job.type);
  if (!url && (!resourceId || !node)) url = outputUrl(output, job.type);
  const fromNode = !url && node ? await readNodeOutput(connection, { project: job.project, node, type: job.type, resourceId }) : undefined;
  url ??= fromNode?.url;
  const fileRef = artifact?.file_ref ?? artifact?.fileRef ?? output.file_ref ?? output.fileRef;
  if (!url && typeof fileRef === "string" && connection.schemas.has("inspect_media")) {
    url = outputUrl(await connection.call("inspect_media", { fileRef }), job.type);
  }
  if (url) return withConsumption([{ type: "url" as const, mediaType: job.type, url }], data.task, data, output, fromNode?.taskInfo);
}

export async function collect(connection: LibTvConnection, job: OutputTask, signal?: AbortSignal): Promise<Assets> {
  if (!job.taskId && !job.node) throw new Error("未收到 LibTV 生成任务 ID，请到目标项目核对，不会重新提交");
  let readyChecks = 0;
  let canvasOnly = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    let result: Data = {};
    if (job.taskId && !canvasOnly) {
      try { result = await connection.call("task_status", { project_id: job.project, task_id: job.taskId }); }
      catch (error) {
        if (!job.node || (error as { code?: string })?.code !== "TASK_CONTEXT_UNAVAILABLE") throw error;
        canvasOnly = true;
      }
    }
    const data = result.data ?? result;
    if (job.taskId && data.task_id && data.task_id !== job.taskId) throw new Error("LibTV 任务编号不匹配，已停止下载");
    if (canvasOnly && job.node) {
      const media = await readNodeOutput(connection, { type: job.type, project: job.project, node: job.node, canvasTaskId: job.taskId, resourceId: job.resourceId });
      if (media?.url) return withConsumption([{ type: "url" as const, mediaType: job.type, url: media.url }], media.taskInfo);
    } else {
      const assets = await readOutput(connection, job, result);
      if (assets) return assets;
    }
    // 云端完成和节点写入可能不同步。只轮询已有任务，不重提生成。
    if (taskState(result) === "success" && ++readyChecks >= 4) {
      throw new Error("LibTV 已生成成功，但暂未读到可下载的媒体，请复查原任务，无需重新生成");
    }
    await setTimeout(readyChecks ? 2500 : Math.min(3000 + attempt * 1000, 15000), undefined, { signal });
  }
  throw new Error("LibTV 原任务仍在处理或状态未确认，请稍后复查原任务");
}

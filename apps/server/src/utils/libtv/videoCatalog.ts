import { join } from "node:path";
import { mkdir, readFile, writeAtomicSync } from "@toonflow/file";
import { aspectRatioPattern, type Provider } from "@toonflow/providers";
import { libtvDirectory } from "./cli";
import { activeClient } from "./oauth";
import { withVideoConnection, type VideoConnection } from "./mcp";

const file = join(libtvDirectory, "videoModels.json");
type Model = Provider["models"][number];
interface Catalog { clientId: string; models: Model[]; syncedAt: string; skipped: number }
const syncing = new Map<string, Promise<Catalog>>();

export function argument(connection: VideoConnection, name: string, ...names: string[]) {
  const props = connection.schemas.get(name)?.properties ?? {};
  return names.find(key => Object.hasOwn(props, key));
}

export function projectField(connection: VideoConnection, tool: string) {
  return argument(connection, tool, "project_id", "projectId", "projectUuid", "project");
}

export function videoTools(connection: VideoConnection) {
  const schema = connection.schemas.get("generate_video")?.properties ?? {};
  const submit = connection.schemas.get("generation_submit")?.properties;
  const textTool = submit?.idempotency_key && submit.request ? "generation_submit" : "generate_video";
  const video = !!(schema.idempotency_key && schema.model && schema.prompt && schema.params)
    && schema.run?.const !== false && (!schema.run?.enum || schema.run.enum.includes(true));
  if ((!video && textTool === "generate_video") || !connection.schemas.has("doctor") || !projectField(connection, "target_project") ||
      !argument(connection, "task_status", "idempotency_key")) {
    throw new Error("LibTV 未提供可按原请求复查的视频生成接口");
  }
  const supported = (tool: string, keys: string[]) => keys.every(key => argument(connection, tool, key))
    && connection.schemas.get(tool)?.required?.every(key => keys.includes(key)) !== false;
  const project = projectField(connection, "upload_media");
  const upload = video && !!schema.startFrameNode && supported("upload_ticket", ["file_name", "mime_type", "size"])
    && supported("upload_complete", ["ticket_id"]) && supported("upload_media", [...(project ? [project] : []), "type", "name", "url"]);
  return { schema, upload, textTool };
}

export async function videoContract(connection: VideoConnection, id: string) {
  const key = argument(connection, "get_model", "model", "modelKey", "model_key", "name");
  if (!key) throw new Error("LibTV 未提供可识别的模型查询参数");
  const result = await connection.call("get_model", { [key]: id });
  const contract = result.inputContract ?? result.data?.inputContract;
  if (!contract?.model || !contract.parameterSchemas) throw new Error("LibTV 视频参数协议已变化，请重新同步");
  return contract;
}

function options(field: any): string[] {
  const list = field?.enum ?? field?.options ?? field?.values;
  if (!Array.isArray(list)) return [];
  return [...new Set(list.map(item => String(item?.value ?? item)).filter(value => /^[\w.:+-]{1,48}$/.test(value)))];
}

export function videoModel(id: string, label: string, contract: any, upload: boolean): Model | undefined {
  if (/draft|样片/i.test(id + label)) return;
  const fields = contract.parameterSchemas;
  const duration = options(fields.duration).map(Number).filter(value => Number.isInteger(value) && value > 0 && value <= 120);
  const min = Number(fields.duration?.minimum ?? fields.duration?.min);
  const max = Number(fields.duration?.maximum ?? fields.duration?.max);
  const step = Number(fields.duration?.step ?? fields.duration?.multipleOf ?? 1);
  if (!duration.length && min >= 1 && max <= 120 && Number.isInteger(step) && step >= 1) {
    for (let value = min; value <= max; value += step) duration.push(value);
  }
  const resolution = options(fields.resolution).filter(item => /^\d+[pk]$/i.test(item));
  const ratio = options(fields.ratio ?? fields.ratio_t2v).filter(item => aspectRatioPattern.test(item));
  const mode: Model["mode"] = [];
  const modes = JSON.stringify(contract.intents ?? contract.supportedIntents ?? contract.modes ?? contract.modeTypes ?? fields.modeType ?? []);
  if (/text[_-]?(?:to|2)[_-]?video|text-to-video|文生视频/i.test(modes)) mode.push("text");
  if (upload && /singleImage2video|image[_-]?(?:to|2)[_-]?video|first[_-]?frame|首帧/i.test(modes)) mode.push("singleImage");
  if (!mode.length || !duration.length || !resolution.length) return;
  const sound = options(fields.enableSound);
  const audio = sound.includes("on") && sound.includes("off") ? "optional" : undefined;
  return { type: "video", id, label, durationResolutionMap: [{ duration, resolution, ratio }], mode, audio };
}

export async function syncVideoModels() {
  const clientId = await activeClient();
  if (!clientId) throw Object.assign(new Error("请先登录 LibTV MCP"), { status: 403 });
  const current = syncing.get(clientId);
  if (current) return current;
  const request = withVideoConnection(async connection => {
    if (connection.clientId !== clientId) throw new Error("LibTV 登录已变更，请重新同步");
    for (const name of ["search_models", "get_model", "task_status"]) {
      if (!connection.schemas.has(name)) throw new Error("本次 LibTV 授权缺少 " + name);
    }
    const { upload } = videoTools(connection);
    const type = argument(connection, "search_models", "type", "modality", "mediaType", "kind");
    const result = await connection.call("search_models", type ? { [type]: "video" } : {});
    const data = result.data ?? result;
    const candidates = data.models ?? data.matches ?? data.items ?? data;
    if (!Array.isArray(candidates) || !candidates.length || candidates.length > 500) throw new Error("未获取到 LibTV 视频模型，保留原目录");
    const models: Model[] = [];
    const seen = new Set<string>();
    for (const item of candidates) {
      const id = item.modelKey ?? item.key ?? item.id ?? item.model;
      const label = item.modelName ?? item.name ?? item.label ?? id;
      if (typeof id !== "string" || !id.trim() || id.length > 200 || typeof label !== "string" || !label.trim() || label.length > 200
        || seen.has(id) || (item.modality && item.modality !== "video")) continue;
      seen.add(id);
      const model = videoModel(id, label, await videoContract(connection, id), upload);
      if (model) models.push(model);
    }
    if (!models.length) throw new Error("未发现符合当前参数要求的视频模型，保留原目录");
    const catalog = { clientId: connection.clientId, models, syncedAt: new Date().toISOString(), skipped: seen.size - models.length };
    await mkdir(libtvDirectory, { recursive: true, mode: 0o700 });
    if (await activeClient() !== clientId) throw new Error("LibTV 登录已变更，同步已停止");
    writeAtomicSync(file, JSON.stringify(catalog), { mode: 0o600 });
    return catalog;
  }).finally(() => { syncing.delete(clientId); });
  syncing.set(clientId, request);
  return request;
}

async function readCatalog(): Promise<Catalog | undefined> {
  try { return JSON.parse(await readFile(file, "utf8")); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw new Error("无法读取 LibTV MCP 视频目录，请重新同步");
  }
}

export async function catalogReady(clientId: string, modelId?: string) {
  const catalog = await readCatalog();
  return catalog?.clientId === clientId && catalog.models.some(model => !modelId || model.id === modelId);
}

export async function videoProviderSource() {
  // 退出后保留可选择的模型配置。实际提交还需核对新登录账号同步的目录。
  const models = (await readCatalog())?.models ?? [];
  const definition = { id: "libtvMcp", label: "LibTV · MCP", version: "1.0.0", rules: [], models, readme: "独立授权的 LibTV 视频渠道" };
  return `export default ${JSON.stringify(definition).slice(0, -1)},
    async generateVideo(request) { return this.tool.libtvMcp.generateVideo(request); },
    async resumeTask(data) { return this.tool.libtvMcp.resume(data); }
  };`;
}

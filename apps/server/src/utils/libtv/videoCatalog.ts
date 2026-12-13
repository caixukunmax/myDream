import { join } from "node:path";
import { mkdir, readFile, writeAtomicSync } from "@toonflow/file";
import { aspectRatioPattern, type Provider } from "@toonflow/providers";
import { libtvDirectory } from "./cli";
import { activeClient } from "./oauth";
import { withLibTvConnection, type LibTvConnection } from "./mcp";

const file = join(libtvDirectory, "mcpModels.json");
const kinds = ["image", "video", "audio"] as const;
type Kind = typeof kinds[number];
type Model = Provider["models"][number];
type VideoMode = NonNullable<NonNullable<Model["videoModeOptions"]>[number]["mode"]>;
type Voices = NonNullable<Model["voices"]>;
type Schema = { properties?: Record<string, any>; anyOf?: Schema[] };
type Contract = { model: string; modality: Kind; promptSchema?: { maxLength?: number }; parameterSchemas: Record<string, Schema>; frameInputSchemas?: Record<string, Schema> };
interface Catalog { clientId: string; models: Model[]; syncedAt: string; skipped: number }
const syncing = new Map<string, Promise<Catalog>>();
export const designId = "minimax-voice-design";

export async function modelContract(connection: LibTvConnection, id: string, type: Kind): Promise<Contract> {
  const result = await connection.call("get_model", { model: id });
  const data = result.data ?? result;
  const contract = data.inputContract;
  if (data.modelKey !== id || contract?.modality !== type || !contract.model || !contract.parameterSchemas) {
    throw new Error("LibTV 模型协议已变化，请重新同步");
  }
  return contract;
}

function options(field: any): string[] {
  const list = field?.enum ?? (field?.const != null ? [field.const] : []);
  return Array.isArray(list) ? list.map(String).filter(value => /^[\w.:+-]{1,48}$/.test(value)) : [];
}

export function alternatives(schema?: Schema): Record<string, any>[] {
  if (!schema) return [];
  return (schema.anyOf ?? [schema]).flatMap(item => item.properties ? [item.properties] : []);
}

// MCP 当前不返回素材数量约束。按官方公开模型规格限制，运行时无需启动 CLI。
const imageLimits: Record<string, number> = {
  "nebula-3": 14, "lib-prism": 7, "lib-image-2.6-a": 14, "lib-image-2.6-s": 14, "kling-image-4.0": 10,
  "doubao-seedream-5-5": 10, "minimax-h3-image": 10, "minimax-h3-image-hs": 10, "mj-niji8": 20,
  "lib-image-2.5-s": 14, "lib-image-2.5-f": 14, "lib-image-2": 14, "nebula-2-flash": 7, "nebula-2.1": 7, "nebula-ultra": 7,
  "doubao-seedream-5-0-pro": 10, "qwen-image-3": 3, "flux-3-image": 10, "mj-v8.2": 6, "mj-v8.1": 6,
  "mj-v7": 6, "jimeng-4.6": 6, "z-image": 1, "mj-niji7": 4, qwen: 2, "qwen-edit": 2, "seedream-4": 6,
};
export function imageLimit(id: string) { return Object.hasOwn(imageLimits, id) ? imageLimits[id]! : 0; }

function videoRow(p: Record<string, any>) {
  const duration = options(p.duration).map(Number).filter(value => Number.isInteger(value) && value > 0 && value <= 120);
  const { minimum, maximum, multipleOf = 1 } = p.duration ?? {};
  if (!duration.length && minimum >= 1 && maximum <= 120 && Number.isInteger(multipleOf) && multipleOf >= 1) {
    for (let value = minimum; value <= maximum; value += multipleOf) duration.push(value);
  }
  const resolution = options(p.resolution ?? p.resolution_txt ?? p.quality ?? p.quality_4k);
  const ratio = options(p.ratio ?? p.ratio_t2v ?? p.ratio_auto).filter(value => aspectRatioPattern.test(value));
  return duration.length && resolution.length ? [{ duration, resolution, ratio }] : [];
}

function videoModel(model: Model, contract: Contract, upload: boolean) {
  if (/draft|样片/i.test(model.id + model.label)) return;
  const { parameterSchemas: schemas, frameInputSchemas: frames } = contract;
  const fields = alternatives(schemas.generate);
  const mode: VideoMode[] = [];
  const optionsList: NonNullable<Model["videoModeOptions"]> = [];
  if (fields.length && !["MiniMax-Hailuo-2.3-Fast", "viduq2-turbo"].includes(model.id)) mode.push("text");
  if (upload && frames?.generate) mode.push("singleImage");
  if (upload && frames?.interpolate && schemas.interpolate) mode.push("startEndRequired");
  if (upload && schemas.reference) {
    const seed = model.id.startsWith("star-video");
    const max = model.id === "star-video2.5" ? 50 : model.id === "star-video2.5-flash" ? 20 : model.id === "wanx2.7-video" ? 5 : 15;
    const count = seed ? max === 50 ? 30 : max === 20 ? 10 : 9 : Math.min(max, 7);
    const refs: Extract<VideoMode, unknown[]> = [`imageReference:${count}`];
    if (seed || /^(wanx|happywan|kling-v4|magi-2|minimax-h3)/i.test(model.id)) {
      refs.push(`videoReference:${seed ? 3 : 1}`, `audioReference:${seed ? max === 50 ? 10 : max === 20 ? 5 : 3 : 1}`);
    }
    mode.push(refs);
    optionsList.push({ mode: refs, label: "全能参考", maxReferences: max });
  }
  const rows = [...fields, ...alternatives(schemas.reference), ...alternatives(schemas.interpolate)].flatMap(videoRow);
  if (!mode.length || !rows.length) return;
  model.durationResolutionMap = [...new Map(rows.map(row => [JSON.stringify(row), row])).values()];
  model.mode = mode;
  model.videoModeOptions = optionsList;
  if (fields.some(p => ["on", "off"].every(value => options(p.enableSound).includes(value)))) model.audio = "optional";
  return model;
}

async function systemVoices(connection: LibTvConnection) {
  const voices = new Map<string, Voices>();
  if (!connection.schemas.has("list_voices") || !connection.schemas.has("synthesize_speech")) return voices;
  for (let page = 1; page <= 50; page++) {
    const result = await connection.call("list_voices", { isSystem: true, page, pageSize: 100 });
    const { list, total } = result.data ?? result;
    if (!Array.isArray(list)) throw new Error("LibTV 系统音色目录异常，保留原目录");
    for (const item of list) {
      if (!item.isSystem || typeof item.voiceId !== "string" || !item.voiceId || item.voiceId.startsWith("libtv_v_")
        || typeof item.name !== "string" || !item.name || typeof item.supportedModels !== "string") continue;
      for (const key of item.supportedModels.split(",")) {
        const group = voices.get(key.trim()) ?? [];
        if (!group.some(v => v.voice === item.voiceId)) group.push({ voice: item.voiceId, title: item.name });
        voices.set(key.trim(), group);
      }
    }
    if (!list.length || page * 100 >= total) break;
  }
  return voices;
}

function adapt(model: Model, contract: Contract, voices: Map<string, Voices>, upload: boolean) {
  if (model.type === "video") return videoModel(model, contract, upload);
  const fields = alternatives(contract.parameterSchemas.generate);
  if (!fields.length) return;
  if (model.type === "image") {
    const limit = upload ? imageLimit(model.id) : 0;
    model.mode = ["qwen-edit", "qwen-image-3"].includes(model.id) ? [] : ["text"];
    if (limit) model.mode.push("singleImage");
    if (limit > 1) model.mode.push("multiReference");
    if (!model.mode.length) return;
    model.imageRatios = [...new Set(fields.flatMap(p => options(p.ratio)).filter(value => aspectRatioPattern.test(value)))];
    const sizes = [...new Set(fields.flatMap(p => options(p.resolution ?? p.quality)))];
    model.imageSizes = sizes.length ? sizes : ["auto"];
  } else {
    model.audioPurpose = fields.some(p => p.instrumental) ? "music" : "speech";
    model.audioOutput = "automatic";
    if (model.audioPurpose === "speech") {
      const minimax = model.id.startsWith("speech-2.8-");
      model.voices = voices.get(minimax ? "minimax-speech" : model.id);
      if (minimax && !model.voices?.length) return;
    }
  }
  return model;
}

async function discoverModels(connection: LibTvConnection): Promise<Catalog> {
  const { clientId, schemas } = connection;
  if (!schemas.get("task_status")?.properties?.task_id || !schemas.get("generation_submit")?.properties?.kind) {
    throw new Error("LibTV 未提供可复查的生成接口");
  }
  const upload = ["upload_ticket", "upload_complete", "upload_media"].every(name => schemas.has(name));
  const candidates: Model[] = [];
  const seen = new Set<string>();
  for (const type of kinds) {
    const result = await connection.call("search_models", { action: "search", nodeType: type });
    const { matches } = result.data ?? result;
    if (!Array.isArray(matches) || !matches.length || matches.length > 500) throw new Error("LibTV 模型列表异常，保留原目录");
    for (const { modelKey: id, modelName: label } of matches) {
      if (typeof id !== "string" || !/^[\w.-]{1,190}$/.test(id) || seen.has(id) || typeof label !== "string" || !label.trim() || label.length > 200) continue;
      seen.add(id);
      candidates.push({ id, label, type });
    }
  }
  const voices = await systemVoices(connection);
  let index = 0;
  const entries: (Model | undefined)[] = [];
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (index < candidates.length) {
      const i = index++;
      const model = candidates[i]!;
      const contract = await modelContract(connection, model.id, model.type as Kind);
      entries[i] = adapt(model, contract, voices, upload && schemas.has(model.type === "video" ? "generate_video" : "create_node"));
    }
  }));
  const models = entries.filter((item): item is Model => !!item);
  if (kinds.some(type => !models.some(item => item.type === type))) throw new Error("LibTV 模型目录不完整，保留原目录");
  const skipped = candidates.length - models.length;
  if (schemas.has("design_voice") && !seen.has(designId)) {
    models.push({ id: designId, label: "MiniMax 音色设计 · 试听", type: "audio", audioOutput: "automatic" });
  }
  const catalog = { clientId, models, syncedAt: new Date().toISOString(), skipped };
  await mkdir(libtvDirectory, { recursive: true, mode: 0o700 });
  if (await activeClient() !== clientId) throw new Error("LibTV 登录已变更，同步已停止");
  writeAtomicSync(file, JSON.stringify(catalog), { mode: 0o600 });
  return catalog;
}

export async function syncMcpModels() {
  const clientId = await activeClient();
  if (!clientId) throw Object.assign(new Error("请先登录 LibTV MCP"), { status: 403 });
  const current = syncing.get(clientId);
  if (current) return current;
  const request = withLibTvConnection(async connection => {
    if (connection.clientId !== clientId) throw new Error("LibTV 登录已变更，请重新同步");
    return discoverModels(connection);
  }).finally(() => syncing.delete(clientId));
  syncing.set(clientId, request);
  return request;
}

async function readCatalog(): Promise<Catalog | undefined> {
  try { return JSON.parse(await readFile(file, "utf8")); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw new Error("无法读取 LibTV MCP 目录，请重新同步");
  }
}

export async function catalogReady(clientId: string) {
  const catalog = await readCatalog();
  return catalog?.clientId === clientId && kinds.every(type => catalog.models.some(model => model.type === type));
}

export async function selectedModel(clientId: string, type: Kind, id: string) {
  const catalog = await readCatalog();
  const model = catalog?.models.find(item => item.type === type && item.id === id);
  if (catalog?.clientId !== clientId || !model) throw new Error("请先同步当前 LibTV 账号的模型并重新选择");
  return model;
}

export async function mcpProviderSource() {
  const models = (await readCatalog())?.models ?? [];
  const definition = { id: "libtvMcp", label: "LibTV · MCP", version: "2.0.0", rules: [], models, readme: "图片、视频和音频共用 LibTV 授权" };
  return `export default ${JSON.stringify(definition).slice(0, -1)},
    async generateImage(request) { return this.tool.libtvMcp.generate("image", request); },
    async generateVideo(request) { return this.tool.libtvMcp.generate("video", request); },
    async generateAudio(request) { return this.tool.libtvMcp.generate("audio", request); },
    async resumeTask(data) { return this.tool.libtvMcp.resume(data); }
  };`;
}

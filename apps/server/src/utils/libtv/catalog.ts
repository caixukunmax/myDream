import { join } from "node:path";
import { existsSync, readFile, writeAtomic } from "@toonflow/file";
import { aspectRatioPattern, type Provider } from "@toonflow/providers";
import { z } from "zod";
import { callLibTv, libtvDirectory, libtvPath } from "./cli";

const catalogFile = join(libtvDirectory, "catalog.json");
const kinds = ["image", "video", "audio"] as const;
type Kind = typeof kinds[number];
type Model = Provider["models"][number];
type Field = { enum?: unknown[]; min?: number; max?: number; step?: number; default?: unknown; originalField?: string };
type Spec = {
  properties: Record<string, Field> & { modeType?: { items?: Record<string, number[]> }; voiceCard?: { voiceConfig?: { allowAuto?: boolean } } };
  config?: { settings?: Record<string, string[]> | string[] };
};
type Entry = { model: Model; fields: Record<string, string[]> };
interface Catalog { syncedAt: string; entries: Entry[]; skipped: string[] }
const match = z.object({ modelKey: z.string().regex(/^[a-zA-Z0-9][\w.-]{0,190}$/), modelName: z.string().trim().min(1).max(200) });

function choices(field?: Field) {
  if (!field) return [];
  const options = field.enum?.map(option => typeof option === "object" && option ? (option as { value: unknown }).value : option) ?? [];
  const result = new Set<string>();
  for (const value of options) if (["number", "string"].includes(typeof value) && /^[\w.:+-]{1,48}$/.test(String(value))) result.add(String(value));
  return [...result];
}

function normalize(type: Kind, id: string, label: string, schema: Spec): Entry | undefined {
  const p = schema.properties, settings = schema.config?.settings;
  const supports = (mode: string) => !!settings && !Array.isArray(settings) && Object.hasOwn(settings, mode);
  const modes = p.modeType?.items;
  const fields: Entry["fields"] = {};
  for (const key of ["resolution", "quality", "ratio", "ratio_t2v", "duration", "enableSound", "language", "format", "sampleRate"]) {
    if (p[key]) fields[key] = choices(p[key]);
  }
  const model: Model = { id, label, type };
  const ratio = (fields.ratio_t2v?.length ? fields.ratio_t2v : fields.ratio)?.filter(value => aspectRatioPattern.test(value));
  if (type === "image") {
    const [min = 0, max = 0] = modes?.image2image ?? [];
    model.mode = [];
    if (!min && (supports("text2image") || modes?.image2image)) model.mode.push("text");
    if (min <= 1 && max >= 1) model.mode.push("singleImage");
    if (!model.mode.length) return;
    model.imageRatios = ratio ?? [];
    model.imageSizes = fields.resolution?.length ? fields.resolution : fields.quality?.length ? fields.quality : ["auto"];
  } else if (type === "video") {
    // 样片需要单独的成片确认流程，不把它当成普通生成。
    if (/draft/i.test(id)) return;
    model.mode = [];
    if (supports("text2video") || modes?.text2video) model.mode.push("text");
    if (modes?.singleImage2video && modes.singleImage2video[0]! <= 1 && modes.singleImage2video[1]! >= 1) model.mode.push("singleImage");
    const duration = (fields.duration ?? []).map(Number).filter(value => Number.isInteger(value) && value > 0 && value <= 120);
    const { min, max, step = 1 } = p.duration ?? {};
    if (!duration.length && min && max && min > 0 && max <= 120 && Number.isInteger(step) && step >= 1) {
      for (let value = min; value <= max; value += step) duration.push(value);
    }
    const resolution = fields.resolution?.filter(value => /^\d+(p|k)$/i.test(value));
    if (!model.mode.length || !duration.length || !resolution?.length) return;
    model.durationResolutionMap = [{ duration, resolution, ratio }];
    if (fields.enableSound?.includes("on") && fields.enableSound.includes("off")) model.audio = "optional";
  } else {
    if (!p.instrumental && !p.voiceCard?.voiceConfig?.allowAuto) return;
    model.audioPurpose = p.instrumental ? "music" : "speech";
    model.audioOutput = fields.format && fields.sampleRate ? "selectable" : "automatic";
  }
  return { model, fields };
}

export async function libtvCatalog(): Promise<Catalog> {
  const empty = { syncedAt: "", entries: [], skipped: [] };
  if (!libtvPath()) return empty;
  try {
    const bundled = join(import.meta.dir, "libtv", "catalog.json");
    const catalog = JSON.parse(await readFile(existsSync(catalogFile) ? catalogFile : bundled, "utf8"));
    return Array.isArray(catalog?.entries) ? catalog : empty;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return empty;
    throw new Error("LibTV 目录读取失败，请重新同步");
  }
}

let syncing: Promise<Catalog> | undefined;
export function syncLibTv() {
  return syncing ??= discover().finally(() => { syncing = undefined; });
}
async function discover(): Promise<Catalog> {
  const candidates: (z.infer<typeof match> & { type: Kind })[] = [];
  const skipped: string[] = [];
  const seen = new Set<string>();
  for (const type of kinds) {
    const result = JSON.parse(await callLibTv(["model", "search", "--type", type]));
    if (!Array.isArray(result.matches) || !result.matches.length || result.matches.length > 250) throw new Error("LibTV 模型列表异常，保留原目录");
    for (const item of result.matches) {
      const parsed = match.safeParse(item);
      if (!parsed.success || seen.has(parsed.data.modelKey)) continue;
      seen.add(parsed.data.modelKey);
      candidates.push({ type, ...parsed.data });
    }
  }
  const entries: Entry[] = [];
  let index = 0;
  // 详情查询有并发上限，任何网络故障均不覆盖已同步的目录。
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (index < candidates.length) {
      const { type, modelKey, modelName } = candidates[index++]!;
      const info = JSON.parse(await callLibTv(["model", modelKey]));
      const entry = info.modality === type && info.modelKey === modelKey && info.schema?.properties
        ? normalize(type, modelKey, modelName, info.schema) : undefined;
      if (entry) entries.push(entry);
      else skipped.push(modelName);
    }
  }));
  if (!entries.length) throw new Error("未发现适配的 LibTV 模型，保留原目录");
  const order = new Map(candidates.map((item, i) => [item.modelKey, i]));
  entries.sort((a, b) => order.get(a.model.id)! - order.get(b.model.id)!);
  const catalog = { syncedAt: new Date().toISOString(), entries, skipped: skipped.sort() };
  await writeAtomic(catalogFile, JSON.stringify(catalog), { mode: 0o600 });
  return catalog;
}

export async function libtvProviderSource() {
  const { entries } = await libtvCatalog();
  const definition = { id: "libtv", label: "LibTV · CLI", version: "1.0.0", rules: [], models: entries.map(entry => entry.model), readme: "通过官方 CLI 生成到指定的 LibTV 项目，并取回结果。" };
  return `export default ${JSON.stringify(definition).slice(0, -1)},
    async generateImage(request) { return this.tool.libtv.generate('image', request); },
    async generateVideo(request) { return this.tool.libtv.generate('video', request); },
    async generateAudio(request) { return this.tool.libtv.generate('audio', request); },
    async resumeTask(data) { return this.tool.libtv.resume(data); }
  };`;
}

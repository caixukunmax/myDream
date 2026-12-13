import { createHash } from "node:crypto";
import { join } from "node:path";
import { readFile, writeAtomic } from "@toonflow/file";
import type { Provider } from "@toonflow/providers";
import { callXyq } from "./cli";
import { credentialId, getXyqConfig, xyqDirectory, type XyqConfig } from "./config";

type ProviderModel = Provider["models"][number];
export interface XyqModel {
  model: ProviderModel;
  selector: string;
  ratios: Record<string, string | number>;
  resolutions: string[];
  efforts: string[];
  seed: boolean;
  text: boolean;
  reference: boolean;
  firstLastFrame?: boolean;
  draft?: boolean;
  fixedResolution?: string;
  promptLimit?: number;
  modeRatios: { text: string[]; reference: string[] };
  limits: { image?: number; video?: number; audio?: number; total?: number; imageBytes?: number };
}
interface Catalog { credentialId: string; syncedAt: string; models: XyqModel[]; skipped: { name: string; reason: string }[] }
const catalogPath = join(xyqDirectory, "catalog.json");
const seedanceProfiles = new Map([
  ["seedance2.0_vision", "seedance20"],
  ["seedance2.0_fast_vision", "seedance20Fast"],
  ["Seedance_2.5", "seedance25"],
  ["Seedance_2.5_flash", "seedance25Flash"],
  ["Seedance_2.5_draft", "seedance25Draft"],
]);

function promptRules(selector: string, type: ProviderModel["type"]) {
  const profile = type === "video" ? seedanceProfiles.get(selector) : undefined;
  return profile ? { associationSkills: "seedance", promptProfile: `references/${profile}.md` } : {};
}

const strings = (value: unknown): string[] => Array.isArray(value) ? [...new Set(value.filter((item): item is string => typeof item === "string" && !!item))] : [];

function normalizeModel(detail: Record<string, any>, type: "image" | "video"): XyqModel {
  const data = detail.model;
  if (data?.kind !== type || typeof data.name !== "string" || !data.name || data.disabled) throw new Error("官方模型不可用");
  if (data.parameter_config?.need_available_combinations) throw new Error("参数组合需要专用界面，暂未适配");
  const supported = type === "image" ? ["ratio", "resolution", "effort"] : ["ratio", "resolution", "duration", "seed"];
  for (const dimension of [...(data.parameter_config?.dimensions ?? []), ...supported.map(key => data[key]).filter(Boolean)]) {
    if (dimension.active_when_any?.length || dimension.key && dimension.required_field && !supported.includes(dimension.key)) throw new Error("包含尚未适配的条件参数或必填参数");
  }
  const selector = type === "image" ? data.name : data.key;
  if (typeof selector !== "string" || !selector || selector.length > 300) throw new Error("缺少官方模型标识");
  const draft = type === "video" && selector === "Seedance_2.5_draft";
  if (type === "video" && /draft/i.test(selector) && !draft) throw new Error("该样片模型的两阶段协议暂未适配");
  const ratios: Record<string, string | number> = {};
  for (const value of data.ratio?.options ?? []) {
    if (type === "image" && Number.isSafeInteger(value) && typeof data.ratio.option_labels?.[String(value)] === "string") ratios[data.ratio.option_labels[String(value)]] = value;
    if (type === "video" && typeof value === "string" && (value === "adaptive" || /^\d+:\d+$/.test(value))) ratios[value] = value;
  }
  if (data.ratio?.required_field && !Object.keys(ratios).length) throw new Error("未返回可用的必填比例");
  const resolutions = strings(data.resolution?.options), efforts = type === "image" ? strings(data.effort?.options) : [];
  // 官方 CLI 的两个 Mini 标识允许省略分辨率，由服务端固定使用 720p。
  let fixedResolution: string | undefined;
  if (type === "video" && !resolutions.length) {
    // 官方 Draft CLI 两阶段都省略分辨率；样片固定 480p，成片固定 1080p。
    if (draft) fixedResolution = "480p";
    else if (typeof data.built_in_resolution === "string") fixedResolution = data.built_in_resolution;
    else if (["Seedance_2.0_mini", "Seedance_2.0_mini_lite"].includes(selector)) fixedResolution = "720p";
  }
  if (fixedResolution) resolutions.push(fixedResolution);
  if (data.resolution?.required_field && !resolutions.length || data.effort?.required_field && !efforts.length) throw new Error("缺少必填参数选项");
  const limits: XyqModel["limits"] = {};
  for (const [key, field] of Object.entries({ image: "image_total_limit", video: "video_total_limit", audio: "audio_total_limit", total: "total_limit", imageBytes: "max_image_size_bytes" })) {
    const value = data.material_limits?.[field];
    if (Number.isSafeInteger(value) && value >= 0) limits[key as keyof typeof limits] = value;
  }
  const modes = Array.isArray(data.creation_modes) ? data.creation_modes.filter((mode: any) => mode.enabled === true) : undefined;
  const referenceMode = modes?.find((mode: any) => mode.key === "reference_generation");
  const emptyReference = referenceMode?.validation_policy?.required_video_count === 0;
  const text = type === "image" || !modes || modes.some((mode: any) => mode.key === "text_to_video") || emptyReference;
  // 旧目录未下发 creation_modes 时，使用明确的素材能力标记；不以模型名称推测能力。
  const reference = type === "image" || !!referenceMode || (!modes && data.is_support_ordered_material === true && (limits.image ?? 0) > 0);
  const frameMode = modes?.find((mode: any) => mode.key === "first_last_frame" && mode.generate_type === 1);
  const firstLastFrame = !!frameMode || (!modes && data.is_support_generate_mode_selection === true && data.is_support_first_frame_image === true && data.is_support_last_frame_image === true);
  const modeRatios = { text: Object.keys(ratios), reference: Object.keys(ratios) };
  for (const [kind, key] of [["text", "text_to_video"], ["reference", "reference_generation"]] as const) {
    const mode = modes?.find((item: any) => item.key === key);
    if (mode) {
      const options = strings(mode.ratio?.options);
      if (!options.length) throw new Error("创作模式的比例策略未核实");
      modeRatios[kind] = options;
    }
  }
  if (!text && !reference && !firstLastFrame) throw new Error("当前节点未适配该模型的创作模式");
  const rules: NonNullable<ProviderModel["rules"]>[number][] = [];
  const model: ProviderModel = { id: `${type}${createHash("sha256").update(selector).digest("hex").slice(0, 24)}`, label: data.name, type, rules, ...promptRules(selector, type) };
  if (draft) model.videoDraft = { previewResolution: "480p", finalResolution: "1080p" };
  const seed = type === "video" && (data.parameter_config?.dimensions ?? []).some((item: any) => item.key === "seed" && item.option_list?.some((option: any) => option.value === "fixed" && !option.disabled));
  if (seed) rules.push({ type: "inputNumber", field: "seed", title: "种子", value: null, props: { min: 0, max: 2147483647, precision: 0, placeholder: "留空随机" } });
  if (efforts.length) rules.push({ type: "select", field: "effort", title: "质量", value: efforts.includes(data.effort.default) ? data.effort.default : efforts[0], options: efforts.map(value => ({ value, label: value })) });
  if (type === "image") {
    model.mode = ["text", "singleImage", "multiReference"];
    model.imageSizes = resolutions;
    model.imageRatios = Object.keys(ratios);
  } else {
    const duration = data.duration;
    let durations = Array.isArray(duration?.options) ? [...new Set<number>(duration.options.filter((value: unknown) => Number.isInteger(value) && Number(value) > 0 && Number(value) <= 600))] : [];
    if (!durations.length && Number.isInteger(duration?.min) && Number.isInteger(duration?.max) && Number.isInteger(duration?.step) && duration.min > 0 && duration.max >= duration.min && duration.step > 0 && duration.max <= 600) {
      durations = Array.from({ length: Math.floor((duration.max - duration.min) / duration.step) + 1 }, (_, index) => duration.min + index * duration.step);
    }
    if (!durations.length) throw new Error("未提供可核实的整数秒时长范围");
    if (!Object.keys(ratios).length || !resolutions.length) throw new Error("缺少视频比例或分辨率选项");
    model.durationResolutionMap = [{ duration: durations, resolution: resolutions, ratio: Object.keys(ratios) }];
    model.mode = text && !emptyReference ? ["text"] : [];
    model.videoModeOptions = model.mode.length ? [{ mode: "text", label: "文生视频", description: "仅使用提示词生成视频。", ratios: modeRatios.text.filter(value => value !== "adaptive") }] : [];
    if (reference) {
      const kinds = (["image", "video", "audio"] as const).filter(kind => (limits[kind] ?? 0) > 0);
      const references = kinds.map(kind => `${kind}Reference:${limits[kind]}` as `${"image" | "video" | "audio"}Reference:${number}`);
      if (references.length) {
        model.mode.push(references);
        model.videoModeOptions.push({ mode: references, label: kinds.includes("audio") && kinds.includes("video") ? "全能参考" : kinds.includes("video") ? "图像与视频参考" : "多图参考",
          description: `${kinds.map(kind => `${({ image: "图片", video: "视频", audio: "音频" })[kind]}最多 ${limits[kind]} 个`).join(" · ")}${emptyReference ? "；也可仅输入提示词。" : "。"}`,
          ratios: modeRatios.reference, allowEmptyReferences: emptyReference });
      }
    }
    if (firstLastFrame) {
      const frameRatios = frameMode ? strings(frameMode.ratio?.options) : Object.keys(ratios).filter(value => value === "adaptive");
      if (!frameRatios.length) throw new Error("首尾帧模式的比例策略未核实");
      model.mode.push("endFrameOptional");
      model.videoModeOptions.push({ mode: "endFrameOptional", label: "首尾帧", description: "连接 1–2 张图片：第一张为首帧，第二张为尾帧；不支持视频或音频参考。", ratios: frameRatios });
    }
    if (!model.mode.length) throw new Error("参考素材能力未核实");
  }
  return { model, selector, ratios, resolutions, efforts, seed, text, reference, firstLastFrame, fixedResolution, ...(draft ? { draft: true } : {}),
    promptLimit: Number.isInteger(data.max_prompt_length) && data.max_prompt_length > 0 ? Math.min(data.max_prompt_length, 20000) : 20000, limits, modeRatios };
}

export async function getXyqCatalog(config?: XyqConfig): Promise<Catalog> {
  const current = config ?? await getXyqConfig();
  const empty = { credentialId: credentialId(current), syncedAt: "", models: [], skipped: [] };
  if (!current.accessKey && !current.browserId) return empty;
  try {
    const data = JSON.parse(await readFile(catalogPath, "utf8")) as Catalog;
    if (data.credentialId !== empty.credentialId) return empty;
    if (!Array.isArray(data.models) || !Array.isArray(data.skipped) || typeof data.syncedAt !== "string") throw new Error("小云雀模型目录损坏，请重新同步");
    data.models = data.models.map(item => ({ ...item, model: { ...item.model, ...promptRules(item.selector, item.model.type) } }));
    return data;
  } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; return empty; }
}
let syncing: Promise<Catalog> | undefined;
export function syncXyqCatalog() {
  if (syncing) return syncing;
  syncing = (async () => {
    const config = await getXyqConfig();
    const models: XyqModel[] = [], skipped: Catalog["skipped"] = [];
    for (const type of ["image", "video"] as const) {
      const list = await callXyq(["model", "list", "--type", type, "--refresh"], config);
      if (!Array.isArray(list.models) || list.models.length > 200) throw new Error("小云雀模型列表格式不正确");
      for (const item of list.models) {
        const selector = type === "image" ? item.name : item.key;
        if (typeof selector !== "string" || !selector) throw new Error("模型列表缺少官方标识");
        const detail = await callXyq(["model", "describe", selector, "--type", type], config);
        try { models.push(normalizeModel(detail, type)); }
        catch (error) { skipped.push({ name: String(item.name || selector), reason: (error as Error).message }); }
      }
    }
    if (credentialId(await getXyqConfig()) !== credentialId(config)) throw new Error("配置已变化，请重新同步模型");
    const catalog = { credentialId: credentialId(config), syncedAt: new Date().toISOString(), models, skipped };
    await writeAtomic(catalogPath, JSON.stringify(catalog, null, 2), { mode: 0o600 });
    return catalog;
  })().finally(() => { syncing = undefined; });
  return syncing;
}
export async function xyqProviderSource() {
  const catalog = await getXyqCatalog();
  const definition = { id: "xiaoyunque", label: "小云雀", version: "1.0.0", rules: [], models: catalog.models.map(item => item.model), readme: "在设置 → 媒体模型 → 小云雀 → 配置与同步中网页授权或配置 Key 并同步官方模型。支持图片、视频生成，结果保存到当前项目。" };
  return `export default ${JSON.stringify(definition).slice(0, -1)},
    async generateImage(request) { return this.tool.xiaoyunque.generate('image', request); },
    async generateVideo(request) { return this.tool.xiaoyunque.generate('video', request); },
    async resumeTask(data) { return this.tool.xiaoyunque.resume(data); }
  };`;
}

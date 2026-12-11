import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { isAbsolute, join, relative } from "node:path";
import { readFile, realpath, stat } from "@toonflow/file";
import type { Provider, ProviderTaskData } from "@toonflow/providers";
import { getConfig, localAddress, type EngineId } from "./config";
import { acquireSlot } from "./control";
import { engineFetch, engineJson, pause } from "./transport";
import { h3Durations, h3Frames, h3ModeOptions, h3ReferenceMode, localModelLabels } from "./catalog";
import { getStatus as getFfmpegStatus } from "@/utils/ffmpeg";
import mossWorkflow from "./workflows/mossWorkflow.json";
import qwenWorkflow from "./workflows/qwenWorkflow.json";
import h3Workflow from "./workflows/h3Workflow.json";

type ImageRequest = Parameters<NonNullable<Provider["generateImage"]>>[0];
type VideoRequest = Parameters<NonNullable<Provider["generateVideo"]>>[0];
type AudioRequest = Parameters<NonNullable<Provider["generateAudio"]>>[0];
type MediaInput = NonNullable<ImageRequest["images"]>[number];
type MediaAsset = Awaited<ReturnType<NonNullable<Provider["generateImage"]>>>[number];
type Graph = Record<string, { class_type: string; inputs: Record<string, any> }>;
const templates = { mossT2i: mossWorkflow, qwenEdit: qwenWorkflow, h3Full1130: h3Workflow };
function failed(message: string): never { throw Object.assign(new Error(message), { code: "MEDIA_TASK_FAILED" }); }
function filePart(value: unknown) { return typeof value === "string" && value.length > 0 && value.length < 512 && !/[\\/:\u0000-\u001f]/.test(value) && value !== "." && value !== ".."; }
function subfolder(value: unknown): value is string { return typeof value === "string" && value.length < 2048 && !/[\\:\u0000-\u001f]/.test(value) && (!value || value.split("/").every(filePart)); }

async function inputBytes(input: MediaInput) {
  if (input.type === "binary") return new Uint8Array(input.data);
  if (input.type === "base64") return new Uint8Array(Buffer.from(input.data.replace(/^data:[^;]+;base64,/, ""), "base64"));
  const url = new URL(input.url);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error("参考素材地址无效");
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(60000) });
  if (!response.ok || Number(response.headers.get("content-length")) > 100 * 1024 * 1024) throw new Error("参考素材读取失败或超过 100 MB");
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > 100 * 1024 * 1024) throw new Error("参考素材超过 100 MB");
  return bytes;
}
async function upload(baseUrl: string, input: MediaInput, kind: "image" | "video" | "audio", key: string, index: number, signal?: AbortSignal) {
  const bytes = await inputBytes(input);
  if (!bytes.length || bytes.length > 100 * 1024 * 1024) throw new Error("参考素材须为不超过 100 MB 的非空文件");
  const mime = input.mimeType ?? ({ image: "image/png", video: "video/mp4", audio: "audio/wav" })[kind];
  if (!mime.startsWith(`${kind}/`)) throw new Error("参考素材类型与当前输入不符");
  const extension = ({ "image/jpeg": "jpg", "audio/mpeg": "mp3", "audio/x-wav": "wav", "video/quicktime": "mov", "video/x-matroska": "mkv", "video/x-msvideo": "avi" } as Record<string, string>)[mime] ?? mime.split("/")[1];
  if (!extension || !/^[a-z0-9]+$/i.test(extension)) throw new Error("参考素材格式无效");
  const form = new FormData();
  form.set("image", new Blob([bytes], { type: mime }), `${kind}${index}.${extension}`);
  form.set("subfolder", `toonflow/${key}`); form.set("type", "input");
  const response = await engineFetch(baseUrl, "/upload/image", { method: "POST", body: form }, signal, 60000);
  const file = await response.json() as { name: string; subfolder: string };
  if (!filePart(file.name) || !subfolder(file.subfolder ?? "")) throw new Error("引擎上传结果路径无效");
  const path = [file.subfolder, file.name].filter(Boolean).join("/");
  if (kind === "image") return { file: path };
  const query = new URLSearchParams({ type: "input", filename: file.name, subfolder: file.subfolder ?? "" });
  const info = await engineJson(baseUrl, `/cglide/probe?${query}`, undefined, signal, 60000);
  const duration = Number(info.duration);
  if (!Number.isFinite(duration) || duration < 2 || duration > 15) throw new Error(`H3 每段${kind === "video" ? "参考视频" : "参考音频"}须为 2–15 秒，当前${Number.isFinite(duration) ? `为 ${duration} 秒` : "无法确认时长"}`);
  return { file: path, duration };
}

async function prepareH3Driver(baseUrl: string, name: string, clipId: string, input: MediaInput,
  source: { file: string; duration?: number }, frames: number, key: string, signal?: AbortSignal) {
  const duration = frames / 24;
  if (!source.duration || source.duration > duration + 0.001) throw new Error("驱动配音超过本镜时长，请先调整时长或裁剪配音，不会自动截断台词");
  const status = await getFfmpegStatus();
  const binary = status.tools.ffmpeg;
  if (!binary.path || binary.error) throw new Error("音频驱动需要可用的 FFmpeg，请先在设置中配置");
  const bytes = await inputBytes(input);
  const wave = await new Promise<Buffer>((done, reject) => {
    const child = execFile(binary.path!, ["-v", "error", "-nostdin", "-protocol_whitelist", "pipe", "-i", "pipe:0", "-map", "0:a:0",
      "-af", "apad", "-t", String(duration), "-ar", "32000", "-ac", "2", "-c:a", "pcm_s16le", "-f", "wav", "pipe:1"],
      { encoding: "buffer", windowsHide: true, signal, timeout: 60000, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout) => error ? reject(new Error("驱动配音补静音失败", { cause: error })) : done(stdout));
    child.stdin?.on("error", reject);
    child.stdin?.end(bytes);
  });
  const padded = await upload(baseUrl, { type: "binary", data: wave, mimeType: "audio/wav" }, "audio", key, 1, signal);
  if (!padded.duration || Math.abs(padded.duration - duration) > 0.03) throw new Error("驱动音轨时长与本镜不一致，未提交生成");
  const sliced = await engineJson(baseUrl, "/banzhang/audio/auto_slice", { name, files: [padded.file], shrink_frames: false }, signal, 60000);
  if (sliced["成功"] !== true || sliced["驱动段数"] !== 1) throw new Error("H3 音频驱动未写入，未提交生成");
  const tracks = await engineJson(baseUrl, `/banzhang/audio/tracks?${new URLSearchParams({ name })}`, undefined, signal, 30000);
  const driver = tracks["驱动"]?.[clipId];
  if (driver?.v !== 1 || !subfolder(driver.file) || !driver.file || driver.from !== 0 || driver.to !== frames
    || driver.fps !== 24 || driver.tracks !== 1 || driver["音源被裁短"] || !Number.isFinite(Number(driver["有效秒"]))
    || Math.abs(Number(driver["有效秒"]) - duration) > 0.03) {
    throw new Error("H3 驱动档案与当前配音或时长不一致，未提交生成");
  }
  return { name, clipId, file: driver.file, sourceSeconds: source.duration, duration, silenceSeconds: duration - source.duration, frames };
}

async function comfyGraph(request: ImageRequest | VideoRequest, baseUrl: string, key: string, signal?: AbortSignal) {
  if (!Object.hasOwn(templates, request.model)) throw new Error("本地图片或视频模型无效");
  const graph = structuredClone(templates[request.model as keyof typeof templates]) as Graph;
  const seed = request.other?.seed ?? 1;
  if (!Number.isInteger(seed) || Number(seed) < 0 || Number(seed) > 2147483647) throw new Error("种子须为 0 到 2147483647 的整数");
  if (request.model !== "h3Full1130") {
    const images = request.images ?? [];
    if (request.model === "mossT2i" && images.length || images.length > 9 || request.model === "qwenEdit" && !images.length) throw new Error("MOSS 为文生图；Qwen Edit 需要 1 到 9 张参考图");
    const cast = Object.values(graph).find(node => node.class_type === "CSGlideImageCastCS")!;
    const state = JSON.parse(cast.inputs.qwen_data);
    const ratio = request.ratio ?? "1:1";
    if (!/^(1:1|16:9|9:16|4:3|3:4)$/.test(ratio)) throw new Error("不支持该图片比例");
    const [rw, rh] = ratio.split(":").map(Number) as [number, number];
    const size = (request as ImageRequest).size ?? "2K";
    if (!["2K", "4K"].includes(size)) throw new Error("本地图片最终尺寸支持 2K 或 4K");
    // 工作流在第二阶段放大两倍，这里设置基础画布尺寸。
    const side = size === "4K" ? 2048 : 1024;
    const width = Math.round(side * rw / Math.max(rw, rh) / 16) * 16;
    const height = Math.round(side * rh / Math.max(rw, rh) / 16) * 16;
    cast.inputs.qwen_data = JSON.stringify({ ...state, prompt: request.prompt, rewrite: false, canvas: { w: width, h: height }, canvas_from_ref: false });
    for (const node of Object.values(graph)) if (node.class_type === "KSampler") node.inputs.seed = seed;
    const refs = [];
    for (const [index, image] of images.entries()) refs.push(await upload(baseUrl, image, "image", key, index, signal));
    if (refs.length) {
      const rack: [string, Graph[string]] = Object.entries(graph).find(([, node]) => node.class_type === "CSGlideH3MediaRackCS") ?? ["toonflowReferences", { class_type: "CSGlideH3MediaRackCS", inputs: {} }];
      graph[rack[0]] = rack[1];
      cast.inputs.refs = [rack[0], 0];
      rack[1].inputs.rack_data = JSON.stringify({ slots: { images: refs, videos: [], audios: [] } });
    }
  } else {
    const video = { ...request } as VideoRequest & { referenceOrder?: ({ type: "image" | "video" | "audio"; index: number } | { type: "firstFrame" | "lastFrame" | "text" })[] };
    // 兼容旧画布及已保存的旧请求，新界面统一使用显式首尾槽。
    const legacyRole = ({ singleImage: "first", startFrameOptional: "last", startEndRequired: "both" } as Record<string, string>)[String(video.mode)];
    if (legacyRole) {
      if (!video.firstFrame && !video.lastFrame && video.images?.length === (legacyRole === "both" ? 2 : 1)) {
        video.firstFrame = legacyRole !== "last" ? video.images[0] : undefined;
        video.lastFrame = legacyRole !== "first" ? video.images[legacyRole === "both" ? 1 : 0] : undefined;
        video.referenceOrder = video.referenceOrder?.map(reference => reference.type === "image"
          ? { type: reference.index === 0 && video.firstFrame ? "firstFrame" : "lastFrame" } : reference);
        video.images = undefined;
      }
      video.mode = "endFrameOptional";
    }
    const duration = h3Durations.findIndex(value => Math.abs(value - Number(video.duration)) < 0.000001);
    if (duration < 0 || video.ratio && !["16:9", "9:16"].includes(video.ratio) || video.resolution && video.resolution !== "576p" || video.generateAudio === false) throw new Error("H3 需选择原生时长档位，支持横竖屏、576p，固定输出音视频");
    if (!video.prompt?.trim()) throw new Error("请填写 H3 生成提示词");
    const counts = { image: video.images?.length ?? 0, video: video.videos?.length ?? 0, audio: video.audios?.length ?? 0 };
    if (video.other?.audioDriver !== undefined && typeof video.other.audioDriver !== "boolean") throw new Error("音频驱动须为开关值");
    const audioDriver = video.other?.audioDriver === true;
    const total = counts.image + counts.video + counts.audio;
    let mode = video.mode;
    if (mode === undefined) {
      if (video.firstFrame || video.lastFrame) mode = "endFrameOptional";
      else mode = total ? h3ReferenceMode : "text";
    }
    const selected = h3ModeOptions.find(item => JSON.stringify(item.mode) === JSON.stringify(mode));
    if (!selected) throw new Error("H3 生成模式无效，请刷新模型并重新选择");
    const first = !!video.firstFrame, last = !!video.lastFrame;
    if (selected.frameRole) {
      if (total || !(first || last)) throw new Error("H3 首尾帧模式需至少一张首帧或尾帧图片；请使用明确的首尾槽位，不能混用普通参考素材");
    } else if (last || first && !selected.optionalFirstFrame) throw new Error("当前模式不支持该首尾帧；全能参考只支持可选首帧锁定");
    if (mode === "text" && total) throw new Error("H3 文生视频模式不使用参考素材");
    const anchoredFirst = selected.optionalFirstFrame === true && first;
    const imageOffset = anchoredFirst ? 1 : 0;
    const referenceCounts = { ...counts, image: counts.image + imageOffset };
    if (Array.isArray(mode) && (!(total + imageOffset) || referenceCounts.image > 9 || counts.video > 3 || counts.audio > 3 || total + imageOffset > 12)) throw new Error("H3 全能参考需要素材，含首帧最多 9 张图片、3 段视频、3 条音频，合计不超过 12 个");
    if (audioDriver && (!Array.isArray(mode) || counts.audio !== 1 || !(referenceCounts.image + counts.video))) throw new Error("H3 音频驱动需使用全能参考，连接一条正式配音及图片或视频参考");
    let driverSource: Awaited<ReturnType<typeof upload>> | undefined;
    const slots: { first?: { file: string }; last?: { file: string }; images: { file?: string }[]; videos: { file?: string }[]; audios: { file?: string }[] } = { images: [], videos: [], audios: [] };
    const firstUpload = video.firstFrame ? await upload(baseUrl, video.firstFrame, "image", key, 0, signal) : undefined;
    if (firstUpload) {
      if (anchoredFirst) slots.images.push(firstUpload);
      else slots.first = firstUpload;
    }
    if (video.lastFrame) slots.last = await upload(baseUrl, video.lastFrame, "image", key, 1, signal);
    for (const [index, image] of (video.images ?? []).entries()) slots.images.push(await upload(baseUrl, image, "image", key, index + imageOffset, signal));
    for (const kind of ["video", "audio"] as const) {
      let seconds = 0;
      const inputs = kind === "video" ? video.videos ?? [] : video.audios ?? [];
      for (const [index, input] of inputs.entries()) {
        const uploaded = await upload(baseUrl, input, kind, key, index, signal);
        seconds += uploaded.duration ?? 0;
        if (seconds > 15) throw new Error(`H3 ${kind === "video" ? "参考视频" : "参考音频"}总时长不超过 15 秒，请先裁剪素材`);
        if (audioDriver && kind === "audio") driverSource = uploaded;
        else slots[kind === "video" ? "videos" : "audios"].push({ file: uploaded.file });
      }
    }
    while (slots.images.length < 9) slots.images.push({});
    while (slots.videos.length < 3) slots.videos.push({});
    while (slots.audios.length < 3) slots.audios.push({});
    const name = `toonflowH3${key.replaceAll("-", "")}`;
    const clip = await engineJson(baseUrl, "/cglide/chain/add_clip", { name, frames: h3Frames[duration], trim_frames: 0 }, signal);
    if (typeof clip.id !== "string" || !clip.id) throw new Error("H3 分段创建失败");
    const chain = { name, clip: clip.id, shot: "" };
    const driver = driverSource ? await prepareH3Driver(baseUrl, name, clip.id, video.audios![0], driverSource, h3Frames[duration]!, key, signal) : undefined;
    const state = { ...JSON.parse(graph["592"]!.inputs.h3_data), mode: Array.isArray(mode) ? "ref2va" : "fl2va",
      ratio: video.ratio ?? "16:9", width: video.ratio === "9:16" ? 576 : 1024, height: video.ratio === "9:16" ? 1024 : 576,
      length: h3Frames[duration], prompt: video.prompt, slots, chain, cont: null, _run_nonce: key, run_result: null, toonflowAudioDriver: driver ?? null,
      toonflowFirstFrame: anchoredFirst ? { file: firstUpload!.file, frameIndex: 0, conditioning: "minimax_keyframes" } : null };
    const references = (video as VideoRequest & { referenceOrder?: { type: string; index?: number }[] }).referenceOrder;
    let text = video.prompt.replace(/\{\{ref (\d+)\}\}/g, (_, number: string) => {
      const reference = references?.[Number(number) - 1];
      if (reference?.type === "firstFrame" && first) return anchoredFirst ? "@图片1" : "@first";
      if (reference?.type === "lastFrame" && last) return "@last";
      if (reference?.type === "text") return `参考 ${number}`;
      if (audioDriver && reference?.type === "audio") return "本段正式配音驱动";
      const label = ({ image: "图片", video: "视频", audio: "音频" } as Record<string, string>)[reference?.type ?? ""];
      const index = reference?.index;
      if (!label || !Number.isSafeInteger(index) || index! < 0 || index! >= counts[reference!.type as keyof typeof counts]) throw new Error("H3 提示词引用无效，请重新选择参考素材");
      return `@${label}${index! + 1 + (reference?.type === "image" ? imageOffset : 0)}`;
    }).replace(/@(image|video|audio)(\d+)/gi, (_, kind: string, number: string) => `@${({ image: "图片", video: "视频", audio: "音频" } as Record<string, string>)[kind.toLowerCase()]}${number}`);
    if (audioDriver && (/@音频\d+|<Audio\s+\d+>/i.test(text))) throw new Error("驱动配音不进入参考音频通道，请移除提示词中的音频参考标签");
    if (selected.frameRole) text = text.replace(/@图片([12])(?!\d)/g, (_, number: string) => {
      const tag = [first ? "@first" : "", last ? "@last" : ""].filter(Boolean)[Number(number) - 1];
      if (!tag) throw new Error("当前 H3 帧模式没有对应的输入图片");
      return tag;
    });
    if (anchoredFirst) text = text.replace(/@first\b/g, "@图片1");
    const used = [...text.matchAll(/@(图片|视频|音频)(\d+)/g)];
    for (const [, kind, number] of used) {
      if (Number(number) < 1 || Number(number) > referenceCounts[({ 图片: "image", 视频: "video", 音频: "audio" } as const)[kind as "图片" | "视频" | "音频"]]) throw new Error("H3 提示词指向不存在的参考素材");
    }
    if (/@first\b/.test(text) && !first || /@last\b/.test(text) && !last) throw new Error("H3 提示词引用的首帧或尾帧未提供");
    // 补齐参考标签；音频驱动独立写入声音流，不重复送进 ref_audios。
    const tags = [first && !anchoredFirst ? "@first" : "", last ? "@last" : "", ...Object.entries(referenceCounts).flatMap(([kind, count]) => Array.from({ length: audioDriver && kind === "audio" ? 0 : count }, (_, index) => `@${({ image: "图片", video: "视频", audio: "音频" } as Record<string, string>)[kind]}${index + 1}`))].filter(Boolean);
    const missing = tags.filter(tag => !new RegExp(`${tag}(?!\\d)`).test(text));
    if (missing.length) text += `\n参考素材：${missing.join(" ")}`;
    state.prompt = text;
    graph["592"]!.inputs.h3_data = JSON.stringify(state);
    graph["507"]!.inputs.desk_data = JSON.stringify({ ...JSON.parse(graph["507"]!.inputs.desk_data), chain, global: "", segs: { [clip.id]: text } });
    graph["257"]!.inputs.rack_data = JSON.stringify({ slots, chain, segs: { [clip.id]: { slots, fps: 0, audio_out: 0 } }, cur: clip.id, shared: false, fps: 0, audio_out: 0 });
    graph["277"]!.inputs.seed = seed;
    if (anchoredFirst) {
      // Ref2VA 的导演台不读取首帧槽；在参考条件之后追加原生第 0 帧锚。
      for (const node of Object.values(graph)) for (const [input, value] of Object.entries(node.inputs)) {
        if (Array.isArray(value) && value[0] === "592" && value[1] === 1) node.inputs[input] = ["toonflowFirstFrame", 0];
      }
      graph.toonflowFirstFrameImage = { class_type: "LoadImage", inputs: { image: firstUpload!.file } };
      graph.toonflowFirstFrame = { class_type: "MiniMaxH3AddGuide", inputs: {
        positive: ["592", 1], latent: ["592", 3], vae: ["252", 0], image: ["toonflowFirstFrameImage", 0], frame_idx: 0,
      } };
    }
    await engineJson(baseUrl, "/cglide/store/desk", { name, cid: clip.id, chain, text }, signal);
    await engineJson(baseUrl, "/cglide/chain/update", { name, id: clip.id, patch: { frames: h3Frames[duration], state } }, signal);
  }
  const definitions = await engineJson(baseUrl, "/object_info", undefined, signal, 30000);
  for (const node of Object.values(graph)) {
    const definition = definitions[node.class_type];
    if (!definition) throw new Error(`ComfyUI 缺少节点：${node.class_type}`);
    for (const [key, rule] of Object.entries({ ...definition.input?.required, ...definition.input?.optional }) as [string, any][]) {
      // LoadImage 下拉只列根目录；上传的子目录文件由其 VALIDATE_INPUTS 校验。
      if (node.class_type === "LoadImage" && key === "image") continue;
      if (Array.isArray(rule?.[0]) && node.inputs[key] && typeof node.inputs[key] === "string" && !rule[0].includes(node.inputs[key])) throw new Error(`ComfyUI 缺少模型或选项：${node.inputs[key]}`);
    }
  }
  return graph;
}

export async function prepareLocalH3Video(request: VideoRequest, signal?: AbortSignal) {
  if (request.model !== "h3Full1130" || request.other?.audioDriver !== true && !request.firstFrame) throw new Error("请先为本地 H3 设置首帧锁定或开启音频驱动");
  const { config } = await getConfig();
  if (!config.comfy.enabled) throw new Error("请先启用 ComfyUI 本地引擎");
  const graph = await comfyGraph(request, config.comfy.baseUrl, randomUUID(), signal);
  const state = JSON.parse(graph["592"]!.inputs.h3_data);
  if (request.other?.audioDriver === true && !state.toonflowAudioDriver) throw new Error("当前工作流没有准备好音频驱动");
  if (request.firstFrame && Array.isArray(request.mode) && (!state.toonflowFirstFrame || graph["277"]!.inputs.positive[0] !== "toonflowFirstFrame")) throw new Error("当前工作流没有接好首帧锚定");
  return { ready: true, submitted: false, ...state.toonflowAudioDriver, mode: state.mode, frames: state.length,
    firstFrame: state.toonflowFirstFrame ?? null, audioDriver: !!state.toonflowAudioDriver,
    referenceImageCount: state.slots.images.filter((slot: { file?: string }) => slot.file).length,
    referenceAudioCount: state.slots.audios.filter((slot: { file?: string }) => slot.file).length,
    firstFrameGuide: graph.toonflowFirstFrame?.inputs ?? null, samplerCondition: graph["277"]!.inputs.positive };
}

async function dramaBody(request: AudioRequest, baseUrl: string, signal?: AbortSignal) {
  const design = request.model === "drama3Design";
  if (!design && request.model !== "drama3Clone") throw new Error("本地音频模型无效");
  if (request.images?.length) throw new Error("Drama3 不支持图片参考");
  const text = request.text?.trim() || request.prompt?.trim();
  if (!text) throw new Error("请输入朗读文本");
  const body: Record<string, unknown> = { text, mode: design ? "design" : "tts", direction: String(request.other?.direction ?? "") };
  if (design) {
    if (request.audios?.length || request.voice) throw new Error("音色设计不使用参考音频，请选择参考音色合成");
    const description = String(request.other?.voiceDescription ?? "").trim();
    if (!description) throw new Error("请填写音色描述");
    body.voice_description = description;
  } else {
    const bindings: Record<string, unknown>[] = [];
    const transcripts = Array.isArray(request.other?.referenceTexts)
      ? request.other.referenceTexts.map(value => String(value))
      : String(request.other?.referenceText ?? "").split(/\r?\n/);
    if (request.voice) bindings.push({ voice_id: request.voice, speaker: 0 });
    for (const [index, audio] of (request.audios ?? []).entries()) {
      const transcript = audio.text?.trim() || transcripts[index]?.trim();
      if (!transcript) throw new Error("每条参考音频都需要准确的转写文本，请在模型设置中填写参考音频转写");
      const bytes = await inputBytes(audio);
      const form = new FormData();
      form.set("audio", new Blob([bytes], { type: audio.mimeType ?? "audio/wav" }), audio.name ?? `reference${index}.wav`);
      const response = await engineFetch(baseUrl, "/api/reference-audio", { method: "POST", body: form }, signal, 60000);
      const reference = await response.json() as { id: string };
      if (!/^[a-f0-9]{32}$/.test(reference.id)) throw new Error("参考音频上传失败");
      bindings.push({ id: reference.id, text: transcript, speaker: 0 });
    }
    if (!bindings.length) throw new Error("请选择已保存的音色，或连接带转写文本的参考音频");
    body.voice_bindings = bindings;
  }
  return body;
}

export async function resumeLocalMedia(data: ProviderTaskData, signal?: AbortSignal): Promise<MediaAsset[]> {
  const engineId = data.localEngineId as EngineId;
  if (!["comfy", "drama3"].includes(engineId) || typeof data.baseUrl !== "string" || typeof data.taskId !== "string" || !filePart(data.taskId)) throw new Error("本地任务提交结果未确认，不能自动重新提交；请在引擎界面核对原任务");
  const baseUrl = localAddress(data.baseUrl);
  let connectionFailures = 0;
  let missingSince: number | undefined;
  while (true) {
    signal?.throwIfAborted();
    if (engineId === "comfy") {
      let history;
      try {
        history = await engineJson(baseUrl, `/history/${encodeURIComponent(data.taskId)}`, undefined, signal);
        connectionFailures = 0;
      } catch (cause) {
        if (signal?.aborted || (cause as { code?: string })?.code !== "LOCAL_ENGINE_UNAVAILABLE" || ++connectionFailures >= 4) throw cause;
        // 已接单后仅重试查询，绝不重发 /prompt。
        await pause(2000, signal);
        continue;
      }
      const entry = history[data.taskId];
      if (entry?.status?.status_str === "error") failed("ComfyUI 工作流执行失败，请检查引擎日志");
      if (!entry) {
        const queue = await engineJson(baseUrl, "/queue", undefined, signal);
        if (!Array.isArray(queue.queue_running) || !Array.isArray(queue.queue_pending)) throw new Error("无法核对 ComfyUI 原任务队列，已保留任务标识");
        const present = [...queue.queue_running, ...queue.queue_pending].some(item => Array.isArray(item) && item[1] === data.taskId);
        if (present) missingSince = undefined;
        else {
          missingSince ??= Date.now();
          if (Date.now() - missingSince >= 15000) failed(`ComfyUI 原任务 ${data.taskId} 已不在队列且没有结果，服务可能已重启；本次未自动重新提交`);
        }
      } else missingSince = undefined;
      if (entry?.status?.completed) {
        const outputs = data.mediaType === "video" ? [entry.outputs?.["467"]] : Object.values(entry.outputs ?? {});
        const files = outputs.filter(Boolean).flatMap((output: any) => Object.values(output).filter(Array.isArray).flat() as any[])
          .filter((file: any) => typeof file?.filename === "string" && (data.mediaType === "video" ? /\.mp4$/i.test(file.filename) : /\.(png|jpe?g|webp)$/i.test(file.filename)));
        const file = files.at(-1);
        if (!file || !filePart(file.filename) || !subfolder(file.subfolder ?? "") || file.type && file.type !== "output") failed("ComfyUI 未返回有效的最终媒体");
        const query = new URLSearchParams({ filename: file.filename, subfolder: file.subfolder ?? "", type: "output" });
        const response = await engineFetch(baseUrl, `/view?${query}`, {}, signal, 120000);
        return [{ type: "binary", mediaType: data.mediaType as "image" | "video", data: new Uint8Array(await response.arrayBuffer()), mimeType: data.mediaType === "video" ? "video/mp4" : response.headers.get("content-type") ?? "image/png", name: file.filename }];
      }
    } else {
      const job = await engineJson(baseUrl, `/api/jobs/${encodeURIComponent(data.taskId)}`, undefined, signal);
      if (["failed", "error", "cancelled", "canceled", "incomplete", "interrupted"].includes(job.status)) failed(`Drama3 任务未完成：${String(job.error ?? job.status).slice(0, 1000)}`);
      if (["complete", "completed"].includes(job.status)) {
        if (typeof data.installDir !== "string" || !data.installDir || typeof job.output !== "string") failed("Drama3 缺少独立安装目录或输出原件");
        const root = await realpath(join(data.installDir, "ui_data/jobs"));
        const path = await realpath(job.output);
        const part = relative(root, path);
        if (!part || part.startsWith("..") || isAbsolute(part) || !/\.wav$/i.test(path)) failed("Drama3 输出不在配置的任务目录内");
        const info = await stat(path);
        if (!info.isFile() || info.size > 100 * 1024 * 1024) failed("Drama3 输出文件无效或超过 100 MB");
        return [{ type: "binary", mediaType: "audio", data: new Uint8Array(await readFile(path)), mimeType: "audio/wav", name: "drama3.wav" }];
      }
    }
    await pause(2000, signal);
  }
}

export async function generateLocalMedia(mediaType: "image" | "video" | "audio", request: ImageRequest | VideoRequest | AudioRequest,
  save: ((data: ProviderTaskData) => Promise<void>) | undefined, signal?: AbortSignal) {
  let release: (() => void) | undefined;
  let submitting = false;
  let accepted = false;
  try {
    // 提交前的配置、连通性与排队检查也必须归为明确失败，不能留下结果未知的任务。
    if (!save) throw new Error("本地引擎生成须通过可恢复的画布任务执行");
    const { config } = await getConfig();
    const engineId = mediaType === "audio" ? "drama3" : "comfy";
    const target = config[engineId];
    if (!target.enabled) throw new Error("请先在本地引擎面板启用该服务");
    const key = randomUUID();
    release = await acquireSlot(key, engineId, localModelLabels[request.model] ?? "本地生成任务", signal);
    const body = engineId === "comfy" ? { prompt: await comfyGraph(request as ImageRequest | VideoRequest, target.baseUrl, key, signal), client_id: `toonflow${key}` }
      : await dramaBody(request as AudioRequest, target.baseUrl, signal);
    const checkpoint: ProviderTaskData = { localEngineId: engineId, baseUrl: target.baseUrl, mediaType, submissionKey: key, installDir: target.installDir, phase: "submitting" };
    await save(checkpoint);
    submitting = true;
    const submitted = await engineJson(target.baseUrl, engineId === "comfy" ? "/prompt" : "/api/jobs", body, signal, 60000);
    const taskId = engineId === "comfy" ? submitted.prompt_id : submitted.id;
    if (typeof taskId !== "string" || !filePart(taskId)) throw new Error("引擎未返回任务标识，请核对原生任务，不能自动重提");
    const received = { ...checkpoint, phase: "accepted", taskId };
    accepted = true;
    await save(received);
    return await resumeLocalMedia(received, signal);
  } catch (error) {
    if (signal?.aborted) throw error;
    if (!accepted && (!submitting || [400, 422].includes((error as { nativeStatus?: number }).nativeStatus ?? 0))) failed(error instanceof Error ? error.message : "本地任务未提交");
    throw error;
  } finally { release?.(); }
}

// 无限扩散 V1，模型和参数见 https://api.wxksai.com/docs/ 。宿主通过静态字面量读取模型。
type Model = ProviderModel & {
  transport?: "urls" | "full" | "multipart" | "size" | "files" | "timed" | "durationMap";
  maxImages?: number;
  maxPrompt?: number;
  maxMiB?: number;
  minImage?: boolean;
};
type Context = ProviderContext & { models: Model[] };
type VideoInput = VideoRequest & {
  referenceOrder?: ({ type: "image" | "video" | "audio"; index: number } | { type: "firstFrame" | "lastFrame" | "text" })[];
};
type Result = {
  id?: string;
  status?: string;
  error?: unknown;
  kind?: string;
  url?: string;
  data?: { url?: string }[];
};
const origin = "https://api.wxksai.com";
const extensions: Record<string, string> = {
  "image/jpeg": "jpg", "image/jpg": "jpg", "image/png": "png", "image/webp": "webp",
  "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm",
  "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/wav": "wav", "audio/mp4": "m4a", "audio/aac": "aac", "audio/ogg": "ogg",
};

function authorization(ctx: Context) {
  const key = typeof ctx.config.apiKey === "string" ? ctx.config.apiKey.trim().replace(/^Bearer\s+/i, "") : "";
  if (!key || /\s/.test(key)) throw new Error("请在设置 → 媒体模型 → 无限扩散 → 配置 API Key 中填写密钥");
  return "Bearer " + key;
}

function httpsUrl(value?: string) {
  if (!value || !/^https:\/\//i.test(value)) throw new Error("无限扩散未返回有效的 HTTPS 文件地址");
  const url = new URL(value);
  if (url.username || url.password) throw new Error("媒体地址不能携带登录凭据");
  return url.href;
}

async function request(ctx: Context, path: string, body?: FormData | Blob | Record<string, unknown>, timeout = 120000) {
  const headers: Record<string, string> = { Authorization: authorization(ctx) };
  let payload: Blob | FormData | string | undefined;
  if (body instanceof FormData || body instanceof Blob) payload = body;
  else if (body) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const content = path.endsWith("/content");
  const paid = path === "/v1/videos" || path.startsWith("/v1/images/");
  const response = await ctx.tool.fetch(origin + path, {
    method: body ? "POST" : "GET", headers, body: payload, redirect: content ? "manual" : "error",
    signal: AbortSignal.timeout(timeout),
  }).catch(() => {
    ctx.signal?.throwIfAborted();
    throw new Error(paid ? "无限扩散提交结果未知，请先查看平台任务日志，避免重复扣费" : "无限扩散网络请求失败，请检查连接");
  });
  if (!response.ok && !(content && [301, 302, 303, 307, 308].includes(response.status))) {
    const detail = ctx.tool.errorMessage(await response.json().catch(() => null));
    const hint = [401, 403].includes(response.status) ? "请检查 API Key、额度和模型权限"
      : paid && response.status >= 500 ? "请核对任务日志，避免重复提交" : "";
    throw new Error(["无限扩散 HTTP " + response.status, detail, hint].filter(Boolean).join("，"));
  }
  return response;
}

async function json(ctx: Context, path: string, body?: FormData | Blob | Record<string, unknown>, timeout?: number): Promise<Result> {
  const response = await request(ctx, path, body, timeout);
  const value = await response.json().catch(() => null);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("无限扩散响应格式异常，请核对平台任务日志");
  return value;
}

function select(ctx: Context, input: VideoRequest | ImageRequest, type: "image" | "video") {
  authorization(ctx);
  const model = ctx.models.find(item => item.id === input.model && item.type === type);
  if (!model || !input.prompt.trim()) throw new Error("请检查无限扩散模型和提示词");
  if (model.maxPrompt && input.prompt.length > model.maxPrompt) throw new Error("此模型提示词最多 " + model.maxPrompt + " 字");
  return model;
}

async function file(ctx: Context, input: MediaInput, kind: string, index: number) {
  let mime = input.mimeType;
  let blob: Blob;
  if (input.type === "url") {
    const response = await ctx.tool.fetch(httpsUrl(input.url), { signal: AbortSignal.timeout(90000) });
    if (!response.ok) throw new Error("读取参考文件失败，HTTP " + response.status);
    blob = await response.blob();
    mime ||= blob.type;
  } else {
    const bytes = input.type === "binary" ? new Uint8Array(input.data) : Buffer.from(input.data.replace(/^data:[^;]+;base64,/, ""), "base64");
    blob = new Blob([bytes], { type: input.mimeType });
  }
  const type = mime?.split(";")[0]?.trim().toLowerCase() ?? "";
  const ext = extensions[type];
  if (!ext || !type.startsWith(kind + "/") || !blob.size || blob.size > 100 * 1024 * 1024) {
    throw new Error("参考文件格式或大小不受支持，请使用 JPG、PNG、WebP、MP4、MOV、WebM 或常用音频文件");
  }
  return { blob, name: kind + (index + 1) + "." + ext, ext, duration: (input as MediaInput & { duration?: number }).duration };
}

function videoPrompt(input: VideoInput) {
  return input.prompt.replace(/\{\{ref (\d+)\}\}/g, (_, n) => {
    const ref = input.referenceOrder?.[Number(n) - 1];
    if (!ref) throw new Error("参考 " + n + " 缺少对应素材，请重新选择引用");
    if (ref.type === "firstFrame") return "首帧";
    if (ref.type === "lastFrame") return "尾帧";
    if (ref.type === "text") return "参考 " + n;
    if (!("index" in ref)) throw new Error("未知参考类型");
    return { image: "图片", video: "视频", audio: "音频" }[ref.type] + (ref.index + 1);
  });
}

function imagePrompt(input: ImageRequest) {
  // 图片节点把文本参考附在末尾，局部重绘会单独附上原图和标记图的对应关系。
  if (input.prompt.includes("当前节点参考编号对应关系：")) return input.prompt;
  const texts = new Set(Array.from(input.prompt.matchAll(/(?:^|\n\n)参考 (\d+)：\n/g), match => Number(match[1])));
  return input.prompt.replace(/\{\{ref (\d+)\}\}/g, (_, n) => {
    const index = Number(n);
    if (texts.has(index)) return "参考 " + n;
    const image = index - [...texts].filter(value => value < index).length;
    if (image < 1 || image > (input.images?.length ?? 0)) throw new Error("参考 " + n + " 缺少对应图片");
    return "图片" + image;
  });
}

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.append(key, value);
  return data;
}

async function imageBody(ctx: Context, input: ImageRequest) {
  const model = select(ctx, input, "image");
  const images = input.images ?? [];
  if (input.mask || (input.n ?? 1) !== 1 || input.quality || input.outputFormat) throw new Error("无限扩散仅支持单张输出，不接受蒙版或额外画质、格式参数");
  if (images.length > (model.maxImages ?? 0)) throw new Error("此模型最多支持 " + model.maxImages + " 张参考图");
  const size = input.size ?? model.imageSizes?.[0];
  const ratio = input.ratio ?? model.imageRatios?.[0];
  if (!size || !model.imageSizes?.includes(size) || !ratio || !model.imageRatios?.includes(ratio)) throw new Error("请选择此图片模型支持的尺寸和比例");
  const fields = { model: input.model, prompt: imagePrompt(input), size, aspect_ratio: ratio };
  if (!images.length) return { ...fields, n: 1 };
  const data = form(fields);
  for (const [i, image] of images.entries()) {
    const { blob, name } = await file(ctx, image, "image", i);
    data.append("image", blob, name);
  }
  return data;
}

async function videoBody(ctx: Context, input: VideoInput) {
  const model = select(ctx, input, "video");
  const { transport, durationResolutionMap: rows } = model;
  const duration = input.duration ?? rows?.[0]?.duration[0];
  const row = rows?.find(item => duration && item.duration.includes(duration)
    && (!input.resolution || item.resolution.includes(input.resolution)) && (!input.ratio || item.ratio?.includes(input.ratio)));
  const resolution = input.resolution ?? row?.resolution[0];
  const ratio = input.ratio ?? row?.ratio?.[0];
  if (!transport || !row || !resolution || !ratio || !duration) throw new Error("请检查此视频模型的时长、分辨率和画幅组合");
  const fields = {
    model: input.model, prompt: videoPrompt(input), seconds: String(duration), aspect_ratio: ratio,
    [transport === "size" ? "size" : "resolution"]: resolution,
  };
  const { images = [], videos = [], audios = [], firstFrame, lastFrame } = input;
  const count = images.length + videos.length + audios.length;
  const frames = !!firstFrame || !!lastFrame || input.mode === "endFrameOptional";
  if (frames && (!firstFrame || count || !model.mode?.includes("endFrameOptional"))) throw new Error("首尾帧模式需要首帧，不能混用普通参考素材");
  if (model.minImage && !images.length) throw new Error("此模型至少需要一张参考图");
  if (!frames && !count && !model.mode?.includes("text")) throw new Error("此模型不支持纯文本生成");
  const mode = frames ? "endFrameOptional" : count || Array.isArray(input.mode) ? model.mode?.find(Array.isArray) : "text";
  if (!mode || (input.mode && JSON.stringify(input.mode) !== JSON.stringify(mode))) throw new Error("请重新选择匹配当前参考素材的视频模式");
  if (!frames && !count) return fields;
  const option = model.videoModeOptions?.find(item => JSON.stringify(item.mode) === JSON.stringify(mode));
  if (option?.maxReferences && count > option.maxReferences) throw new Error("参考素材合计最多 " + option.maxReferences + " 份");
  if (model.id === "nx-seedance-2.5" && videos.length && duration > (resolution === "720p" ? 7 : 17)) {
    throw new Error("NX 带参考视频时，720p 最长 7 秒，480p 最长 17 秒");
  }
  if (["model-1796805438036971", "model-388373234946412546"].includes(model.id) && audios.length && !images.length && !videos.length) {
    throw new Error("此模型的音频需搭配图片或视频");
  }

  const groups = { image: firstFrame ? [firstFrame, ...(lastFrame ? [lastFrame] : [])] : images, video: videos, audio: audios };
  const parts: (Awaited<ReturnType<typeof file>> & { kind: "image" | "video" | "audio"; index: number })[] = [];
  for (const kind of ["image", "video", "audio"] as const) {
    const limit = Array.isArray(mode) ? Number(mode.find(key => key.startsWith(kind + "Reference:"))?.split(":")[1] ?? 0) : 0;
    if (!frames && groups[kind].length > limit) throw new Error("参考素材数量超出模型限制，请检查图片、视频、音频数量");
    for (const [index, inputFile] of groups[kind].entries()) {
      const part = await file(ctx, inputFile, kind, index);
      if (kind !== "image" && (transport === "files" || transport === "durationMap" || (transport === "timed" && kind === "video"))
        && (!part.duration || !Number.isFinite(part.duration) || part.duration <= 0)) throw new Error("此线路需要实际素材时长，请检查 FFprobe 和音视频文件");
      if (transport === "files" && kind !== "image" && !["mp3", "wav", "mp4"].includes(part.ext)) throw new Error("此线路仅接受 MP4 视频、MP3 或 WAV 音频");
      if (kind === "audio" && ["sd25-v", "sd25-qp30", "sd20-ref1007"].includes(model.id) && part.ext !== "mp3") throw new Error("此线路的音频须为 MP3");
      parts.push({ ...part, kind, index });
    }
  }
  if (model.maxMiB && parts.reduce((sum, part) => sum + part.blob.size, 0) > model.maxMiB * 1024 * 1024) throw new Error("参考素材合计超过 " + model.maxMiB + " MiB");
  const timed = parts.filter(part => part.kind !== "image" && part.duration);
  const seconds = timed.reduce((sum, part) => sum + part.duration!, 0);
  if (["seedance-2.5-bd-2", "hm-sd-2.5-30-10-10-deal-x"].includes(model.id) && (timed.some(part => part.duration! <= 2) || seconds >= 30)) {
    throw new Error("此线路要求每段音视频超过 2 秒，合计小于 30 秒");
  }
  if (model.id === "超特快稳定渠道" && (timed.some(part => part.duration! < 2) || seconds > 30)) throw new Error("音视频每段至少 2 秒，合计最多 30 秒");
  if (model.id === "nx-seedance-2.5" && (timed.some(part => part.duration! < 1) ||
    ["audio", "video"].some(kind => timed.filter(part => part.kind === kind).reduce((sum, part) => sum + part.duration!, 0) > 30))) {
    throw new Error("NX 音视频每段至少 1 秒，视频、音频分别合计最多 30 秒");
  }
  if (transport === "multipart") {
    const data = form(fields);
    for (const part of parts) data.append(part.kind + "s", part.blob, part.name);
    return data;
  }

  const body: Record<string, unknown> = { ...fields };
  const upload = "/studio/v1/reference-files?model=" + encodeURIComponent(model.id);
  for (const part of parts) {
    const result = await json(ctx, upload, part.blob);
    if (result.kind !== part.kind + "s") throw new Error(ctx.tool.errorMessage(result) || "无限扩散未识别参考文件类型");
    const url = httpsUrl(result.url);
    if (frames) {
      const field = part.index === 0 ? "first_frame" : "last_frame";
      body[field + (["wxks-video-45s", "model-1796805438036971"].includes(model.id) ? "_url" : "")] = url;
    } else if (transport === "files") {
      ((body.files ??= []) as unknown[]).push({ name: part.name, url, seconds: part.duration });
    } else {
      const key = transport === "full" ? "reference_" + part.kind + "_urls" : part.kind + "s";
      const value = transport === "timed" && part.kind === "video" ? { url, seconds: part.duration } : url;
      ((body[key] ??= []) as unknown[]).push(value);
      if (transport === "durationMap" && part.duration) ((body.reference_seconds ??= {}) as Record<string, number>)[url] = part.duration;
    }
  }
  return body;
}

function taskId(value: unknown) {
  if (typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,256}$/.test(value)) throw new Error("无限扩散任务号无效，请核对平台任务日志，勿重复提交");
  return value;
}

function wait(signal?: AbortSignal) {
  signal?.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", cancel);
      resolve();
    }, 30000);
    function cancel() {
      clearTimeout(timer);
      reject(signal?.reason);
    }
    signal?.addEventListener("abort", cancel, { once: true });
  });
}

async function poll(ctx: Context, id: string, result?: Result): Promise<MediaAsset[]> {
  const path = "/v1/videos/" + id;
  const deadline = Date.now() + 2 * 60 * 60 * 1000;
  while (Date.now() < deadline) {
    result ??= await json(ctx, path, undefined, 60000);
    if (result.id && result.id !== id) throw new Error("无限扩散查询返回了不同的任务号");
    if (result.status === "completed") {
      const response = await request(ctx, path + "/content", undefined, 300000);
      // 仅本站请求携带 Bearer。将临时下载地址交给宿主，沿用大小限制及过期恢复逻辑。
      if (response.status >= 300) {
        const location = response.headers.get("location");
        await response.body?.cancel();
        if (!location) throw new Error("无限扩散下载跳转缺少地址");
        return [{ type: "url", mediaType: "video", url: httpsUrl(new URL(location, origin).href), mimeType: "video/mp4" }];
      }
      if (Number(response.headers.get("content-length")) > 100 * 1024 * 1024 || /json|text/i.test(response.headers.get("content-type") ?? "")) {
        await response.body?.cancel();
        throw new Error("视频下载异常或超过 myDream 的 100 MB 文件限制");
      }
      const data = new Uint8Array(await response.arrayBuffer());
      if (!data.length) throw new Error("无限扩散返回了空视频，请恢复原任务");
      return [{ type: "binary", mediaType: "video", data, mimeType: "video/mp4" }];
    }
    if (result.status === "failed") {
      throw Object.assign(new Error(ctx.tool.errorMessage(result.error) || "无限扩散视频生成失败"), { code: "MEDIA_TASK_FAILED" });
    }
    if (!["queued", "in_progress"].includes(result.status ?? "")) throw new Error(ctx.tool.errorMessage(result) || "无限扩散任务状态未知，请继续查询原任务 " + id);
    await wait(ctx.signal);
    result = undefined;
  }
  throw new Error("等待超时，请恢复原任务 " + id + "，无需重新生成");
}

export default {
  id: "wxksai",
  label: "无限扩散",
  version: "1.0.0",
  readme: "请填写无限扩散 API Key 并保存。可用模型和费用以账号权限及[官方文档](https://api.wxksai.com/docs/)为准。生成时部分视频线路会上传参考素材，临时链接有效期为 8 小时。视频中断后请恢复原任务，避免重复扣费。",
  rules: [{
    type: "input", field: "apiKey", title: "API Key", value: "",
    props: { type: "password", showPassword: true, autocomplete: "off", placeholder: "填写无限扩散 API Key" },
    validate: [{ required: true, whitespace: true, message: "请输入无限扩散 API Key", trigger: "blur" }],
  }],
  models: [
    {
      id: "tt-image-2.5", label: "GPT Image 2.5", type: "image", mode: ["text", "singleImage", "multiReference"],
      imageSizes: ["1K", "2K", "4K"], imageRatios: ["16:9", "9:16", "1:1", "4:3", "3:4", "3:2", "2:3", "5:4", "4:5", "21:9", "2:1", "1:2", "9:21"], maxImages: 16,
    },
    {
      id: "tt-image-2", label: "GPT Image 2", type: "image", mode: ["text", "singleImage", "multiReference"],
      imageSizes: ["1K", "2K", "4K"], imageRatios: ["16:9", "9:16", "1:1"], maxImages: 10,
    },
    {
      id: "banana-2", label: "Nano Banana 2", type: "image", mode: ["text", "singleImage", "multiReference"],
      imageSizes: ["1K", "2K", "4K", "0.5K"], imageRatios: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9", "2:3", "4:5", "5:4", "1:4", "4:1", "1:8", "8:1"], maxImages: 14,
    },
    {
      id: "banana-pro", label: "Nano Banana Pro", type: "image", mode: ["text", "singleImage", "multiReference"],
      imageSizes: ["1K", "2K", "4K"], imageRatios: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9", "2:3", "4:5", "5:4"], maxImages: 14,
    },
    {
      id: "gpt-image-2-line1", label: "GPT Image 2 · 专线 1", type: "image", mode: ["text", "singleImage", "multiReference"],
      imageSizes: ["1K", "2K", "4K"], imageRatios: ["16:9", "9:16", "1:1", "4:3", "3:4"], maxImages: 9,
    },
    {
      id: "gpt-image-2-line2", label: "GPT Image 2 · 专线 2", type: "image", mode: ["text", "singleImage", "multiReference"],
      imageSizes: ["auto"], imageRatios: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9", "3:2", "2:3", "9:21", "1:3", "3:1", "2:1", "1:2"], maxImages: 9,
    },
    {
      id: "gpt-image-2.5-flare", label: "GPT Image 2.5 · Flare", type: "image", mode: ["text", "singleImage", "multiReference"],
      imageSizes: ["1K", "2K", "4K"], imageRatios: ["16:9", "9:16", "1:1", "4:3", "3:4", "3:2", "2:3", "5:4", "4:5", "21:9"], maxImages: 9,
    },
    {
      id: "gpt-image-2.5-sunburst", label: "GPT Image 2.5 · Sunburst", type: "image", mode: ["text", "singleImage", "multiReference"],
      imageSizes: ["1K", "2K", "4K"], imageRatios: ["16:9", "9:16", "1:1", "4:3", "3:4", "3:2", "2:3", "5:4", "4:5", "21:9"], maxImages: 9,
    },
    {
      id: "nano-banana-2-lite", label: "Nano Banana 2 Lite", type: "image", mode: ["text", "singleImage", "multiReference"],
      imageSizes: ["1K"], imageRatios: ["16:9", "9:16", "1:1", "4:3", "3:4", "3:2", "2:3", "5:4", "4:5", "21:9"], maxImages: 9,
    },
    {
      id: "nano-banana-2", label: "Nano Banana 2 · Nano 线路", type: "image", mode: ["text", "singleImage", "multiReference"],
      imageSizes: ["1K", "2K", "4K"], imageRatios: ["16:9", "9:16", "1:1", "4:3", "3:4", "3:2", "2:3", "5:4", "4:5", "21:9"], maxImages: 9,
    },
    {
      id: "nano-banana-pro", label: "Nano Banana Pro · Nano 线路", type: "image", mode: ["text", "singleImage", "multiReference"],
      imageSizes: ["1K", "2K", "4K"], imageRatios: ["16:9", "9:16", "1:1", "4:3", "3:4", "3:2", "2:3", "5:4", "4:5", "21:9"], maxImages: 9,
    },
    {
      id: "nx-seedance-2.5", label: "Seedance 2.5 · NX", type: "video", mode: ["text", ["imageReference:30", "videoReference:10", "audioReference:10"], "endFrameOptional"],
      videoModeOptions: [{mode: ["imageReference:30", "videoReference:10", "audioReference:10"], label: "全能参考", allowEmptyReferences: true}],
      transport: "urls", maxPrompt: 15000, maxMiB: 300,
      durationResolutionMap: [
        {duration: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26], resolution: ["480p"], ratio: ["16:9", "9:16"]},
        {duration: [4, 5, 6, 7, 8, 9, 10, 11], resolution: ["720p"], ratio: ["16:9", "9:16"]},
      ],
    },
    {
      id: "sd-2.5-满血", label: "Seedance 2.5 · 满血", type: "video", mode: ["text", ["imageReference:30", "videoReference:10", "audioReference:10"]],
      videoModeOptions: [{mode: ["imageReference:30", "videoReference:10", "audioReference:10"], label: "全能参考", allowEmptyReferences: true}],
      transport: "full",
      durationResolutionMap: [
        {duration: [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30], resolution: ["480p", "720p", "1080p"], ratio: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"]},
      ],
    },
    {
      id: "hm-sd-2.5-30-10-10-deal-x", label: "Seedance 2.5 · 特价 X", type: "video", mode: ["text", ["imageReference:30", "videoReference:10", "audioReference:10"]],
      videoModeOptions: [{mode: ["imageReference:30", "videoReference:10", "audioReference:10"], label: "全能参考", allowEmptyReferences: true}],
      transport: "urls", maxPrompt: 15000,
      durationResolutionMap: [
        {duration: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30], resolution: ["720p", "1080p", "4k"], ratio: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"]},
      ],
    },
    {
      id: "seedance-2.5-bd-2", label: "Seedance 2.5 · BD-2", type: "video", mode: ["text", ["imageReference:30", "audioReference:10"]],
      videoModeOptions: [{mode: ["imageReference:30", "audioReference:10"], label: "图像与音频参考", allowEmptyReferences: true, maxReferences: 30}],
      transport: "files", maxPrompt: 15000,
      durationResolutionMap: [
        {duration: [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30], resolution: ["720p"], ratio: ["16:9", "9:16"]},
      ],
    },
    {
      id: "超特快稳定渠道", label: "Seedance 2.5 · 超特快稳定渠道", type: "video", mode: ["text", ["imageReference:20", "videoReference:10", "audioReference:10"]],
      videoModeOptions: [{mode: ["imageReference:20", "videoReference:10", "audioReference:10"], label: "全能参考", allowEmptyReferences: true, maxReferences: 20}],
      transport: "files", maxPrompt: 8000,
      durationResolutionMap: [
        {duration: [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30], resolution: ["720p"], ratio: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"]},
      ],
    },
    {
      id: "seedance-2.5-flash", label: "Seedance 2.5 · Flash 限量文生视频", type: "video", mode: ["text"],
      transport: "urls",
      durationResolutionMap: [
        {duration: [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30], resolution: ["720p", "1080p"], ratio: ["16:9", "9:16"]},
      ],
    },
    {
      id: "hm-video-sd-2.5-deal-n", label: "Seedance 2.5 · 特价 N", type: "video", mode: ["text", ["imageReference:20", "videoReference:10", "audioReference:10"]],
      videoModeOptions: [{mode: ["imageReference:20", "videoReference:10", "audioReference:10"], label: "全能参考", allowEmptyReferences: true}],
      transport: "size",
      durationResolutionMap: [
        {duration: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30], resolution: ["480p", "720p"], ratio: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"]},
      ],
    },
    {
      id: "sd-2.5-face", label: "Seedance 2.5 · 人脸参考", type: "video", mode: [["imageReference:30", "videoReference:10", "audioReference:10"]],
      transport: "size", minImage: true, maxPrompt: 15000,
      durationResolutionMap: [
        {duration: [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30], resolution: ["480p", "720p"], ratio: ["16:9", "9:16", "1:1", "4:3", "3:4"]},
      ],
    },
    {
      id: "宽审核渠道", label: "Seedance 2.5 · 宽审核渠道", type: "video", mode: ["text", ["imageReference:20", "videoReference:10", "audioReference:10"]],
      videoModeOptions: [{mode: ["imageReference:20", "videoReference:10", "audioReference:10"], label: "全能参考", allowEmptyReferences: true, maxReferences: 20}],
      transport: "urls", maxPrompt: 8000, maxMiB: 300,
      durationResolutionMap: [
        {duration: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30], resolution: ["720p"], ratio: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"]},
      ],
    },
    {
      id: "sd25-v", label: "Seedance 2.5 · 全能参考 30 秒", type: "video", mode: ["text", ["imageReference:30", "videoReference:10", "audioReference:10"]],
      videoModeOptions: [{mode: ["imageReference:30", "videoReference:10", "audioReference:10"], label: "全能参考", allowEmptyReferences: true}],
      transport: "multipart",
      durationResolutionMap: [
        {duration: [30], resolution: ["720p"], ratio: ["16:9", "9:16"]},
      ],
    },
    {
      id: "sd25-qp30", label: "Seedance 2.5 · 全参 30", type: "video", mode: ["text", ["imageReference:30", "videoReference:10", "audioReference:10"]],
      videoModeOptions: [{mode: ["imageReference:30", "videoReference:10", "audioReference:10"], label: "全能参考", allowEmptyReferences: true}],
      transport: "multipart",
      durationResolutionMap: [
        {duration: [10, 15, 30], resolution: ["720p"], ratio: ["16:9", "9:16"]},
      ],
    },
    {
      id: "sd25-gf1080", label: "Seedance 2.5 · 官渠 1080P", type: "video", mode: ["text", ["imageReference:30", "videoReference:10", "audioReference:10"]],
      videoModeOptions: [{mode: ["imageReference:30", "videoReference:10", "audioReference:10"], label: "全能参考", allowEmptyReferences: true}],
      transport: "multipart",
      durationResolutionMap: [
        {duration: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30], resolution: ["1080p"], ratio: ["16:9", "9:16"]},
      ],
    },
    {
      id: "YB-Seedance-2.5-720P", label: "Seedance 2.5 · 线路二", type: "video", mode: ["text", ["imageReference:30", "audioReference:10"]],
      videoModeOptions: [{mode: ["imageReference:30", "audioReference:10"], label: "图像与音频参考", allowEmptyReferences: true}],
      transport: "multipart",
      durationResolutionMap: [
        {duration: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30], resolution: ["720p"], ratio: ["16:9", "9:16"]},
      ],
    },
    {
      id: "seedance-2.5-ADH", label: "Seedance 2.5 · ADH 1080P", type: "video", mode: ["text", ["imageReference:30", "videoReference:10", "audioReference:10"]],
      videoModeOptions: [{mode: ["imageReference:30", "videoReference:10", "audioReference:10"], label: "全能参考", allowEmptyReferences: true}],
      transport: "durationMap",
      durationResolutionMap: [
        {duration: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30], resolution: ["1080p"], ratio: ["16:9", "9:16"]},
      ],
    },
    {
      id: "sd2.5-op", label: "Seedance 2.5 · 高码率", type: "video", mode: ["text", ["imageReference:30", "videoReference:10", "audioReference:10"]],
      videoModeOptions: [{mode: ["imageReference:30", "videoReference:10", "audioReference:10"], label: "全能参考", allowEmptyReferences: true}],
      transport: "urls", maxPrompt: 45000,
      durationResolutionMap: [
        {duration: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30], resolution: ["480p", "720p", "1080p", "4k"], ratio: ["16:9", "9:16"]},
      ],
    },
    {
      id: "seedance2.5-tejia-special", label: "Seedance 2.5 · 特价特殊版", type: "video", mode: ["text", ["imageReference:10", "videoReference:3", "audioReference:3"]],
      videoModeOptions: [{mode: ["imageReference:10", "videoReference:3", "audioReference:3"], label: "全能参考", allowEmptyReferences: true}],
      transport: "size",
      durationResolutionMap: [
        {duration: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30], resolution: ["720p", "1080p"], ratio: ["16:9", "9:16"]},
      ],
    },
    {
      id: "seedance-2.5-full-720p-9img", label: "Seedance 2.5 · 满血 9 图", type: "video", mode: ["text", ["imageReference:9"]],
      videoModeOptions: [{mode: ["imageReference:9"], label: "多图参考", allowEmptyReferences: true}],
      transport: "multipart",
      durationResolutionMap: [
        {duration: [5, 10, 15], resolution: ["720p"], ratio: ["16:9", "9:16"]},
      ],
    },
    {
      id: "seedance-2.0-fast-通用", label: "Seedance 2.0 · Fast 通用", type: "video", mode: ["text", ["imageReference:9", "audioReference:3"]],
      videoModeOptions: [{mode: ["imageReference:9", "audioReference:3"], label: "图像与音频参考", allowEmptyReferences: true}],
      transport: "size",
      durationResolutionMap: [
        {duration: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], resolution: ["720p"], ratio: ["16:9", "9:16", "1:1", "4:3", "3:4"]},
      ],
    },
    {
      id: "seedance-2.0-mini-720p", label: "Seedance 2.0 · 超特惠", type: "video", mode: [["imageReference:9"]],
      transport: "multipart", minImage: true,
      durationResolutionMap: [
        {duration: [5, 10, 15], resolution: ["720p"], ratio: ["16:9", "9:16", "1:1", "4:3", "3:4"]},
      ],
    },
    {
      id: "sd20-ref1007", label: "Seedance 2.0 · 参考图和音频", type: "video", mode: [["imageReference:9", "audioReference:3"]],
      transport: "multipart", minImage: true,
      durationResolutionMap: [
        {duration: [15], resolution: ["720p"], ratio: ["16:9", "9:16"]},
      ],
    },
    {
      id: "seedance-2.0-fast-480p-900", label: "Seedance 2.0 · 特快 480P", type: "video", mode: ["text", ["imageReference:9", "audioReference:3"]],
      videoModeOptions: [{mode: ["imageReference:9", "audioReference:3"], label: "图像与音频参考", allowEmptyReferences: true}],
      transport: "multipart",
      durationResolutionMap: [
        {duration: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], resolution: ["480p"], ratio: ["16:9", "9:16"]},
      ],
    },
    {
      id: "seedance-2.0-fast-720p-900", label: "Seedance 2.0 · 特快 720P", type: "video", mode: ["text", ["imageReference:9"]],
      videoModeOptions: [{mode: ["imageReference:9"], label: "多图参考", allowEmptyReferences: true}],
      transport: "multipart",
      durationResolutionMap: [
        {duration: [5, 10, 15], resolution: ["720p"], ratio: ["16:9", "9:16"]},
      ],
    },
    {
      id: "seedance-2.0-full-480p-933", label: "Seedance 2.0 · 满血 480P", type: "video", mode: ["text", ["imageReference:9", "videoReference:3", "audioReference:3"]],
      videoModeOptions: [{mode: ["imageReference:9", "videoReference:3", "audioReference:3"], label: "全能参考", allowEmptyReferences: true}],
      transport: "multipart",
      durationResolutionMap: [
        {duration: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], resolution: ["480p"], ratio: ["16:9", "9:16", "1:1", "4:3", "3:4"]},
      ],
    },
    {
      id: "seedance-2.0-full-720p-900", label: "Seedance 2.0 · 满血 720P 10 秒", type: "video", mode: ["text", ["imageReference:9"]],
      videoModeOptions: [{mode: ["imageReference:9"], label: "多图参考", allowEmptyReferences: true}],
      transport: "multipart",
      durationResolutionMap: [
        {duration: [10], resolution: ["720p"], ratio: ["16:9", "9:16", "1:1", "4:3", "3:4"]},
      ],
    },
    {
      id: "seedance-2.0-full-720p-933", label: "Seedance 2.0 · 满血 720P 多参考", type: "video", mode: ["text", ["imageReference:9", "videoReference:9", "audioReference:9"]],
      videoModeOptions: [{mode: ["imageReference:9", "videoReference:9", "audioReference:9"], label: "全能参考", allowEmptyReferences: true}],
      transport: "multipart",
      durationResolutionMap: [
        {duration: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], resolution: ["720p"], ratio: ["16:9", "9:16", "1:1", "4:3", "3:4"]},
      ],
    },
    {
      id: "seedance-2.0-fast-720p-900-15s", label: "Seedance 2.0 · 特快 15 秒", type: "video", mode: ["text", ["imageReference:9"]],
      videoModeOptions: [{mode: ["imageReference:9"], label: "多图参考", allowEmptyReferences: true}],
      transport: "multipart",
      durationResolutionMap: [
        {duration: [15], resolution: ["720p"], ratio: ["16:9", "9:16", "1:1", "4:3", "3:4"]},
      ],
    },
    {
      id: "kp-seedance2.0", label: "Seedance 2.0 · KP", type: "video", mode: ["text", ["imageReference:9", "videoReference:3", "audioReference:3"]],
      videoModeOptions: [{mode: ["imageReference:9", "videoReference:3", "audioReference:3"], label: "全能参考", allowEmptyReferences: true}],
      transport: "urls", maxPrompt: 10000,
      durationResolutionMap: [
        {duration: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], resolution: ["480p"], ratio: ["16:9", "9:16", "1:1", "4:3", "3:4"]},
        {duration: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13], resolution: ["720p"], ratio: ["16:9", "9:16", "1:1", "4:3", "3:4"]},
      ],
    },
    {
      id: "wan3.0-prime", label: "万相 3.0 · Prime", type: "video", mode: ["text", ["imageReference:10", "videoReference:5", "audioReference:5"]],
      videoModeOptions: [{mode: ["imageReference:10", "videoReference:5", "audioReference:5"], label: "全能参考", allowEmptyReferences: true}],
      transport: "multipart",
      durationResolutionMap: [
        {duration: [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30], resolution: ["720p", "1080p"], ratio: ["16:9", "9:16", "1:1", "4:3", "3:4"]},
      ],
    },
    {
      id: "wan3.0-video", label: "万相 3.0 · 标准版", type: "video", mode: ["text", ["imageReference:10", "videoReference:5", "audioReference:5"]],
      videoModeOptions: [{mode: ["imageReference:10", "videoReference:5", "audioReference:5"], label: "全能参考", allowEmptyReferences: true}],
      transport: "multipart",
      durationResolutionMap: [
        {duration: [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30], resolution: ["720p", "1080p"], ratio: ["16:9", "9:16", "1:1", "4:3", "3:4"]},
      ],
    },
    {
      id: "kp-wan3.0", label: "万相 3.0 · KP", type: "video", mode: ["text", ["imageReference:10", "videoReference:5", "audioReference:5"]],
      videoModeOptions: [{mode: ["imageReference:10", "videoReference:5", "audioReference:5"], label: "全能参考", allowEmptyReferences: true}],
      transport: "urls", maxPrompt: 10000,
      durationResolutionMap: [
        {duration: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30], resolution: ["480p"], ratio: ["16:9", "9:16", "1:1", "4:3", "3:4"]},
        {duration: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25], resolution: ["720p"], ratio: ["16:9", "9:16", "1:1", "4:3", "3:4"]},
        {duration: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], resolution: ["1080p"], ratio: ["16:9", "9:16", "1:1", "4:3", "3:4"]},
      ],
    },
    {
      id: "kp-wan3.0-pro", label: "万相 3.0 · KP Pro", type: "video", mode: ["text", ["imageReference:10", "videoReference:5", "audioReference:5"]],
      videoModeOptions: [{mode: ["imageReference:10", "videoReference:5", "audioReference:5"], label: "全能参考", allowEmptyReferences: true}],
      transport: "urls", maxPrompt: 10000,
      durationResolutionMap: [
        {duration: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30], resolution: ["480p"], ratio: ["16:9", "9:16", "1:1", "4:3", "3:4"]},
        {duration: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25], resolution: ["720p"], ratio: ["16:9", "9:16", "1:1", "4:3", "3:4"]},
        {duration: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], resolution: ["1080p"], ratio: ["16:9", "9:16", "1:1", "4:3", "3:4"]},
      ],
    },
    {
      id: "minimax-h3-1-15s", label: "MiniMax H3 · 1–15 秒", type: "video", mode: ["text", ["imageReference:9", "audioReference:3"]],
      videoModeOptions: [{mode: ["imageReference:9", "audioReference:3"], label: "图像与音频参考", allowEmptyReferences: true}],
      transport: "multipart",
      durationResolutionMap: [
        {duration: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], resolution: ["768p", "480p", "1080p"], ratio: ["16:9", "9:16", "1:1", "4:3", "3:4"]},
      ],
    },
    {
      id: "minimax-h3-4-30s", label: "MiniMax H3 · 全能参考", type: "video", mode: ["text", ["imageReference:9", "videoReference:1", "audioReference:3"]],
      videoModeOptions: [{mode: ["imageReference:9", "videoReference:1", "audioReference:3"], label: "全能参考", allowEmptyReferences: true}],
      transport: "multipart",
      durationResolutionMap: [
        {duration: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30], resolution: ["480p", "720p", "768p", "1080p"], ratio: ["16:9", "9:16"]},
      ],
    },
    {
      id: "happy-horse-2.0", label: "Happy Horse 2.0 · 高速", type: "video", mode: ["text", ["imageReference:50", "videoReference:10", "audioReference:10"], "endFrameOptional"],
      videoModeOptions: [{mode: ["imageReference:50", "videoReference:10", "audioReference:10"], label: "全能参考", allowEmptyReferences: true}],
      transport: "urls", maxPrompt: 25000, maxMiB: 200,
      durationResolutionMap: [
        {duration: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], resolution: ["480p"], ratio: ["16:9", "9:16"]},
        {duration: [3, 4, 5, 6, 7, 8], resolution: ["720p"], ratio: ["16:9", "9:16"]},
      ],
    },
    {
      id: "随时挂", label: "Happy Horse 2.0 · 随时挂", type: "video", mode: ["text", ["imageReference:50", "videoReference:10", "audioReference:10"], "endFrameOptional"],
      videoModeOptions: [{mode: ["imageReference:50", "videoReference:10", "audioReference:10"], label: "全能参考", allowEmptyReferences: true}],
      transport: "urls", maxPrompt: 25000, maxMiB: 200,
      durationResolutionMap: [
        {duration: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], resolution: ["480p"], ratio: ["16:9", "9:16"]},
        {duration: [3, 4, 5, 6, 7, 8], resolution: ["720p"], ratio: ["16:9", "9:16"]},
      ],
    },
    {
      id: "model-1796805438036971", label: "HappyWan · 按次", type: "video", mode: ["text", ["imageReference:50", "audioReference:10"], "endFrameOptional"],
      videoModeOptions: [{mode: ["imageReference:50", "audioReference:10"], label: "图像与音频参考", allowEmptyReferences: true}],
      transport: "urls",
      durationResolutionMap: [
        {duration: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45], resolution: ["480p", "720p"], ratio: ["16:9", "9:16"]},
      ],
    },
    {
      id: "model-388373234946412546", label: "HappyWan · 低价按秒", type: "video", mode: ["text", ["imageReference:50", "videoReference:10", "audioReference:10"]],
      videoModeOptions: [{mode: ["imageReference:50", "videoReference:10", "audioReference:10"], label: "全能参考", allowEmptyReferences: true, maxReferences: 50}],
      transport: "timed",
      durationResolutionMap: [
        {duration: [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45], resolution: ["480p", "720p", "1080p"], ratio: ["16:9", "9:16"]},
      ],
    },
    {
      id: "hm-video-happywan-gz", label: "HappyWan · 官转全参", type: "video", mode: ["text", ["imageReference:50", "videoReference:10", "audioReference:10"]],
      videoModeOptions: [{mode: ["imageReference:50", "videoReference:10", "audioReference:10"], label: "全能参考", allowEmptyReferences: true}],
      transport: "timed", maxPrompt: 15000,
      durationResolutionMap: [
        {duration: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45], resolution: ["480p", "720p", "1080p"], ratio: ["16:9", "9:16"]},
      ],
    },
    {
      id: "wxks-video-45s", label: "无限扩散 · 首尾帧 45 秒", type: "video", mode: ["text", "endFrameOptional"],
      transport: "urls", maxPrompt: 25000,
      durationResolutionMap: [
        {duration: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45], resolution: ["480p", "1080p"], ratio: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"]},
      ],
    },
  ],
  async generateImage(this: Context, input: ImageRequest): Promise<MediaAsset[]> {
    const body = await imageBody(this, input);
    const result = await json(this, body instanceof FormData ? "/v1/images/edits" : "/v1/images/generations", body, 900000);
    if (!Array.isArray(result.data) || !result.data.length) throw new Error(this.tool.errorMessage(result) || "无限扩散未返回图片，请核对任务日志");
    return result.data.map(item => ({ type: "url", mediaType: "image", url: httpsUrl(item.url) }));
  },
  async generateVideo(this: Context, input: VideoInput): Promise<MediaAsset[]> {
    const body = await videoBody(this, input);
    const result = await json(this, "/v1/videos", body);
    if (!result.id && result.error) throw new Error(this.tool.errorMessage(result) || "无限扩散视频提交失败");
    const id = taskId(result.id);
    await this.saveTaskData?.({ id });
    return poll(this, id, result.status ? result : undefined);
  },
  async resumeTask(this: Context, data: ProviderTaskData): Promise<MediaAsset[]> {
    return poll(this, taskId(data.id));
  },
};

import { withConsumption, consumptionPatch, recordBalanceEstimate } from "@/utils/media/consumption";
import { randomUUID } from "node:crypto";
import { isAbsolute, join, relative } from "node:path";
import { setTimeout } from "node:timers/promises";
import { mkdir, readFile, realpath, stat, writeFile } from "@toonflow/file";
import type { Provider, ProviderTaskData } from "@toonflow/providers";
import { getVideoModeRatios } from "@toonflow/providers";
import { z } from "zod";
import { callXyq, safeXyqMessage, xyqBalance } from "./cli";
import { credentialId, getXyqConfig, rememberXyqThread, xyqDirectory, type XyqConfig } from "./config";
import { draftOutputSchema, getXyqDraft, saveXyqDraftResults } from "./drafts";
import { reusableXyqThread, withXyqSubmission } from "./session";
import { getXyqCatalog } from "./catalog";
import { readPriceReference } from "@/utils/media/priceReference";

type ImageRequest = Parameters<NonNullable<Provider["generateImage"]>>[0];
type VideoRequest = Parameters<NonNullable<Provider["generateVideo"]>>[0];
type MediaInput = NonNullable<ImageRequest["images"]>[number];
type MediaAsset = Awaited<ReturnType<NonNullable<Provider["generateImage"]>>>[number];
const idSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,256}$/);
const taskSchema = z.strictObject({ xyqJobId: z.uuid(), credentialId: z.string().regex(/^[a-f0-9]{64}$/), teamId: z.string().regex(/^(0|[1-9]\d*)$/), type: z.enum(["image", "video"]), phase: z.enum(["submitting", "accepted", "rejected"]), threadId: idSchema.optional(), runId: idSchema.optional(), requestedThreadId: idSchema.optional(), webThreadLink: z.string().optional(), failureMessage: z.string().max(1600).optional(), stage: z.enum(["draft", "final"]).optional(), draftTaskId: idSchema.optional(), draftSourceJobId: z.uuid().optional(), draftOutputs: z.array(draftOutputSchema).max(20).optional() });
function safeLink(value: unknown) {
  try { const url = new URL(String(value)); return url.protocol === "https:" && url.hostname === "xyq.jianying.com" && !url.username && !url.password ? url.href : undefined; }
  catch { return undefined; }
}
function mediaMime(bytes: Uint8Array, kind: "image" | "video" | "audio") {
  const head = Buffer.from(bytes.subarray(0, 16));
  if (kind === "image") {
    if (head.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
    if (head[0] === 255 && head[1] === 216 && head[2] === 255) return "image/jpeg";
    if (head.toString("ascii", 0, 4) === "RIFF" && head.toString("ascii", 8, 12) === "WEBP") return "image/webp";
    if (/^GIF8[79]a/.test(head.toString("ascii"))) return "image/gif";
  }
  if (kind === "video" && head.toString("ascii", 4, 8) === "ftyp") return "video/mp4";
  if (kind === "video" && head.subarray(0, 4).equals(Buffer.from([26, 69, 223, 163]))) return "video/webm";
  if (kind === "audio") {
    if (head.toString("ascii", 0, 4) === "RIFF" && head.toString("ascii", 8, 12) === "WAVE") return "audio/wav";
    if (head.toString("ascii", 0, 3) === "ID3" || head[0] === 255 && ((head[1] ?? 0) & 224) === 224) return "audio/mpeg";
    if (head.toString("ascii", 4, 8) === "ftyp") return "audio/mp4";
    if (head.toString("ascii", 0, 4) === "fLaC") return "audio/flac";
    if (head.toString("ascii", 0, 4) === "OggS") return "audio/ogg";
  }
  throw new Error(`小云雀${kind === "image" ? "图片" : kind === "video" ? "视频" : "音频"}文件格式不正确`);
}
async function inputBytes(input: MediaInput, maxBytes: number, signal?: AbortSignal) {
  let bytes: Uint8Array;
  if (input.type === "binary") bytes = new Uint8Array(input.data);
  else if (input.type === "base64") bytes = Buffer.from(input.data.replace(/^data:[^;]+;base64,/, ""), "base64");
  else {
    const url = new URL(input.url);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error("参考素材地址无效");
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.any([AbortSignal.timeout(60000), ...(signal ? [signal] : [])]) });
    if (!response.ok || !response.body) throw new Error("读取参考素材失败");
    const reader = response.body.getReader(), chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (let result = await reader.read(); !result.done; result = await reader.read()) {
        size += result.value.byteLength;
        if (size > maxBytes) throw new Error("参考素材超过大小限制");
        chunks.push(result.value);
      }
      bytes = Buffer.concat(chunks);
    } finally { await reader.cancel().catch(() => {}); }
  }
  if (!bytes.length || bytes.length > maxBytes) throw new Error("参考素材为空或超过大小限制");
  return bytes;
}
export async function resumeXyqMedia(value: ProviderTaskData, signal?: AbortSignal, saveTaskData?: (data: ProviderTaskData) => Promise<void>): Promise<MediaAsset[]> {
  return measurePersonalUsage(undefined, signal, () => collectXyqMedia(value, signal, saveTaskData));
}

async function collectXyqMedia(value: ProviderTaskData, signal?: AbortSignal, saveTaskData?: (data: ProviderTaskData) => Promise<void>): Promise<MediaAsset[]> {
  let task = taskSchema.parse(value);
  const link = safeLink(task.webThreadLink);
  if (task.phase === "rejected") throw Object.assign(new Error(task.failureMessage || "小云雀已拒绝本次生成请求"), { code: "MEDIA_TASK_FAILED" });
  if (task.phase !== "accepted" || !task.threadId || !task.runId) throw new Error("小云雀提交结果未确认，不能自动重复提交。请在小云雀官网核对原任务");
  const config = await getXyqConfig();
  if ((!config.accessKey && !config.browserId) || credentialId(config) !== task.credentialId || config.teamId !== task.teamId) throw new Error("请恢复原任务使用的小云雀账号或 Key 和空间，再继续查询");
  const directory = join(xyqDirectory, "jobs", task.xyqJobId, "outputs");
  await mkdir(directory, { recursive: true });
  const root = await realpath(directory);
  for (;;) {
    signal?.throwIfAborted();
    const args = ["query-result", "--thread-id", task.threadId!, "--run-id", task.runId!, "--download-dir", directory];
    let result: Record<string, any>;
    try { result = await callXyq(args, config, signal); }
    catch {
      await setTimeout(10000, undefined, { signal });
      result = await callXyq(args, config, signal);
    }
    if (result.thread_id !== task.threadId || result.run_id !== task.runId || result.team_id !== undefined && String(result.team_id) !== task.teamId) throw new Error("小云雀返回的任务或空间与原任务不一致");
    if (task.stage && result.status === "succeeded" && result.completed === true && Array.isArray(result.videos) && result.videos.length) {
      let draftOutputs = result.videos.map((output: Record<string, unknown>, index: number) => draftOutputSchema.parse({
        index, ...(typeof output.draft === "boolean" ? { draft: output.draft } : {}),
        ...(typeof output.output_path === "string" && output.output_path ? { outputFile: output.output_path } : {}),
        ...(typeof output.draft_task_id === "string" && output.draft_task_id ? { draftTaskId: output.draft_task_id } : {}),
      }));
      // 缺失 ID 保持缺失，仍交付样片；每条结果的原始 ID 先持久化，绝不以 run/asset ID 猜补。
      if (task.stage === "draft") draftOutputs = await saveXyqDraftResults({ xyqJobId: task.xyqJobId, credentialId: task.credentialId, teamId: task.teamId, threadId: task.threadId!, runId: task.runId! }, draftOutputs);
      task = { ...task, draftOutputs };
      await saveTaskData?.(task);
    }
    if (["failed", "canceled", "interrupted"].includes(result.status)) throw Object.assign(new Error(`小云雀任务已${result.status === "failed" ? "失败" : result.status === "canceled" ? "取消" : "中断"}${result.error_message ? `：${safeXyqMessage(result.error_message, config)}` : ""}${link ? `；原任务：${link}` : ""}`), { code: "MEDIA_TASK_FAILED" });
    if (result.status === "input_required") throw new Error(`小云雀等待补充输入，请在原任务页面处理后继续查询${link ? `：${link}` : ""}`);
    if (result.error_message) throw new Error(safeXyqMessage(result.error_message, config));
    if (result.status === "running" && result.completed !== true) { await setTimeout(10000, undefined, { signal }); continue; }
    if (result.status !== "succeeded" || result.completed !== true) throw new Error(`小云雀任务状态未确认，可稍后继续查询${link ? `：${link}` : ""}`);
    const outputs = result[task.type === "image" ? "images" : "videos"];
    if (!Array.isArray(outputs) || !outputs.length || outputs.length > 20) throw new Error("任务已完成，但未返回可用产物；请继续查询原任务");
    const assets: MediaAsset[] = [];
    for (const output of outputs) {
      if (typeof output.output_path !== "string" || !isAbsolute(output.output_path)) throw new Error("小云雀产物路径无效");
      const path = await realpath(output.output_path), inside = relative(root, path);
      if (!inside || isAbsolute(inside) || inside === ".." || inside.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`)) throw new Error("小云雀产物越过任务目录");
      const info = await stat(path);
      if (!info.isFile() || info.size <= 0 || info.size > 100 * 1024 * 1024) throw new Error("小云雀产物为空或超过 100 MB");
      const bytes = await readFile(path);
      assets.push({ type: "binary", mediaType: task.type, data: new Uint8Array(bytes), mimeType: mediaMime(bytes, task.type) });
    }
    return withConsumption(assets, result);
  }
}
export async function generateXyqMedia(type: "image" | "video", request: ImageRequest | VideoRequest, saveTaskData?: (data: ProviderTaskData) => Promise<void>, signal?: AbortSignal) {
  const config = await getXyqConfig(), catalog = await getXyqCatalog(config);
  const selected = catalog.models.find(item => item.model.id === request.model && item.model.type === type);
  if (!selected) throw new Error("请先在设置 → 媒体模型 → 小云雀 → 配置与同步中同步模型并重新选择");
  if (!saveTaskData) throw new Error("当前入口不支持保存异步任务，请从画布节点生成");
  const draftTaskId = request.other?.xyqDraftTaskId, draftSourceJobId = request.other?.xyqDraftSourceJobId;
  if (draftTaskId !== undefined || draftSourceJobId !== undefined) {
    if (type !== "video" || !selected.draft || selected.selector !== "Seedance_2.5_draft") throw new Error("样片转成片必须使用原 Seedance 2.5 Draft 模型");
    if (Object.keys(request.other ?? {}).some(key => !["xyqDraftTaskId", "xyqDraftSourceJobId"].includes(key))) throw new Error("转成片继承样片参数，不接受额外生成参数");
    const video = request as VideoRequest;
    if (request.images?.length || video.videos?.length || video.audios?.length || video.firstFrame || video.lastFrame
      || video.duration !== undefined || video.resolution !== undefined || video.ratio !== undefined || video.mode !== undefined || video.generateAudio !== undefined) throw new Error("转成片继承样片素材、时长、比例和种子，请从样片的转成片按钮提交");
    const source = await getXyqDraft(draftSourceJobId, draftTaskId, config);
    // 只有显式携带已核实样片身份的独立请求才能进入第二阶段；查询和样片完成不调用此分支。
    return submitXyqMedia(type, ["generate-video", "--model", selected.selector, "--draft-task-id", source.draftTaskId, "--source", "toonflow"], randomUUID(), config, saveTaskData, signal,
      { stage: "final", draftTaskId: source.draftTaskId, draftSourceJobId: source.sourceJobId });
  }
  const promptLimit = selected.promptLimit ?? 20000;
  if (!request.prompt?.trim() || request.prompt.length > promptLimit) throw new Error(`请填写 1–${promptLimit} 字的提示词`);
  if ("mask" in request && request.mask) throw new Error("当前小云雀模型不支持遮罩模式");
  if (Object.keys(request.other ?? {}).some(key => !["seed", "effort"].includes(key))) throw new Error("包含当前小云雀模型不支持的参数，请重新选择模型");
  const video = request as VideoRequest, image = request as ImageRequest;
  if (video.generateAudio === true) throw new Error("当前小云雀模型没有可核实的音频开关，请关闭后生成");
  const frames = !!(video.firstFrame || video.lastFrame) || video.mode === "endFrameOptional";
  if (frames && (type !== "video" || !selected.firstLastFrame)) throw new Error("所选模型不支持首尾帧生成，请同步模型并重新选择");
  if (frames && (!video.firstFrame || (request.images?.length ?? 0) + (video.videos?.length ?? 0) + (video.audios?.length ?? 0) > 0)) throw new Error("首尾帧模式需要首帧，可选尾帧；不能混用普通参考素材");
  if (frames && video.mode !== undefined && video.mode !== "endFrameOptional") throw new Error("首尾帧与全能参考模式不能混用");
  const groups = { image: frames ? [video.firstFrame!, ...(video.lastFrame ? [video.lastFrame] : [])] : request.images ?? [], video: video.videos ?? [], audio: video.audios ?? [] };
  const total = groups.image.length + groups.video.length + groups.audio.length;
  const mode = frames ? "endFrameOptional" : video.mode ?? (total ? selected.model.mode?.find(Array.isArray) : selected.model.mode?.find(item => item === "text") ?? selected.model.mode?.find(Array.isArray));
  if (type === "video") {
    if (!selected.model.mode?.some(item => JSON.stringify(item) === JSON.stringify(mode)) || (!frames && (total ? !selected.reference : !selected.text))) throw new Error("所选模型不支持当前创作模式");
    if (!frames && mode === "text" && total) throw new Error("文生视频模式不能传入参考素材");
    for (const kind of ["image", "video", "audio"] as const) {
      const modeLimit = Array.isArray(mode) ? Number(mode.find(item => item.startsWith(`${kind}Reference:`))?.split(":")[1] ?? 0) : frames && kind === "image" ? 2 : 0;
      if (groups[kind].length > modeLimit) throw new Error("参考素材数量超出当前生成模式限制");
    }
  }
  if (selected.limits.total !== undefined && total > selected.limits.total) throw new Error("参考素材总数超过模型限制");
  for (const kind of ["image", "video", "audio"] as const) {
    if (groups[kind].length > (selected.limits[kind] ?? (type === "image" && kind === "image" ? 10 : 0))) throw new Error(`该模型的${({ image: "图片", video: "视频", audio: "音频" })[kind]}参考数量不受支持`);
  }
  const referenceOrder = (request as VideoRequest & { referenceOrder?: { type: string; index?: number }[] }).referenceOrder;
  const prompt = request.prompt.replace(/\{\{ref (\d+)\}\}/g, (_, number: string) => {
    const reference = referenceOrder?.[Number(number) - 1];
    if (!reference) throw new Error("提示词中的参考素材标记无效，请重新选择引用");
    if (reference.type === "text") return `参考文本 ${number}`;
    if (frames && reference.type === "firstFrame") return "图片1";
    if (frames && reference.type === "lastFrame" && video.lastFrame) return "图片2";
    const label = ({ image: "图片", video: "视频", audio: "音频" } as Record<string, string>)[reference.type];
    if (!label || !Number.isSafeInteger(reference.index) || reference.index! < 0 || reference.index! >= groups[reference.type as keyof typeof groups].length) throw new Error("当前小云雀模式不支持此参考标记");
    return `${label}${reference.index! + 1}`;
  });
  const args = [`generate-${type}`, "--model", selected.selector, "--prompt", prompt, "--source", "toonflow"];
  if (selected.draft) args.push("--draft");
  if (Object.keys(selected.ratios).length && request.ratio !== undefined) {
    const ratio = selected.ratios[request.ratio];
    if (ratio === undefined) throw new Error("所选比例不被当前小云雀模型支持");
    const modeRatios = type === "video" ? getVideoModeRatios(selected.model, mode, undefined, undefined, total > 0) : [];
    if (type === "video" && !modeRatios.includes(request.ratio)) throw new Error(`当前创作模式支持的比例：${modeRatios.join("、")}`);
    if (type === "video" && ratio === "adaptive" && !total) throw new Error("自适应比例需要参考素材，请选择固定比例");
    args.push("--ratio", String(ratio));
  }
  const resolution = type === "image" ? image.size : video.resolution;
  if (selected.resolutions.length) {
    if (!resolution || !selected.resolutions.includes(resolution)) throw new Error("请选择该模型支持的尺寸或分辨率");
    if (!selected.fixedResolution) args.push("--resolution", resolution);
  }
  if (type === "video") {
    const row = selected.model.durationResolutionMap?.find(item => item.duration.includes(video.duration ?? -1) && item.resolution.includes(video.resolution ?? ""));
    if (!row) throw new Error("请选择该模型支持的时长和分辨率");
    args.push("--duration", String(video.duration));
    if (frames) args.push("--generate-type", "1");
    else if (total || selected.model.videoModeOptions?.some(item => item.allowEmptyReferences && JSON.stringify(item.mode) === JSON.stringify(mode))) args.push("--task-type", "reference");
    if (!selected.seed && request.other?.seed != null) throw new Error("所选模型未开放固定种子参数");
    if (selected.seed && request.other?.seed != null) {
      const seed = request.other.seed;
      if (!Number.isSafeInteger(seed) || Number(seed) < 0 || Number(seed) > 2147483647) throw new Error("固定种子须为 0 至 2147483647 的整数；随机生成时可不填写种子");
      args.push("--seed", String(seed));
    }
  } else if (image.n !== undefined) {
    if (!Number.isInteger(image.n) || image.n < 1 || image.n > 10) throw new Error("生成数量须为 1–10");
    args.push("--generate-image-count", String(image.n));
  }
  if (selected.efforts.length) {
    const effort = String(request.other?.effort ?? selected.model.rules?.find(rule => rule.field === "effort")?.value ?? "");
    if (!selected.efforts.includes(effort)) throw new Error("所选质量不被当前模型支持");
    args.push("--effort", effort);
  }
  const xyqJobId = randomUUID(), inputDirectory = join(xyqDirectory, "jobs", xyqJobId, "inputs");
  await mkdir(inputDirectory, { recursive: true });
  for (const kind of ["image", "video", "audio"] as const) {
    const inputs = groups[kind];
    for (const [index, input] of inputs.entries()) {
      const bytes = await inputBytes(input, Math.min(100 * 1024 * 1024, kind === "image" ? selected.limits.imageBytes ?? 100 * 1024 * 1024 : 100 * 1024 * 1024), signal);
      const mime = mediaMime(bytes, kind), extension = ({ "image/jpeg": "jpg", "audio/mpeg": "mp3", "audio/mp4": "m4a" } as Record<string, string>)[mime] ?? mime.split("/")[1];
      const path = join(inputDirectory, `${kind}${index}.${extension}`);
      await writeFile(path, bytes, { flag: "wx", mode: 0o600 });
      if (type === "video" && kind === "audio") {
        const metadata = await readPriceReference(inputDirectory, { path: `${kind}${index}.${extension}`, mimeType: mime }, "audio", signal);
        signal?.throwIfAborted();
        const seconds = metadata.duration;
        if (!Number.isFinite(seconds) || !seconds || seconds < 2 || seconds > 15) throw Object.assign(new Error(
          seconds ? `第 ${index + 1} 条参考音频实际为 ${seconds.toFixed(2)} 秒，小云雀要求每条音频为 2–15 秒；请换用合适的音频后再生成。`
            : `无法核实第 ${index + 1} 条参考音频时长，请检查文件和 FFprobe 设置后再生成。`,
        ), { code: "MEDIA_TASK_FAILED", status: 400 });
      }
      args.push(`--${kind}`, path);
    }
  }
  return submitXyqMedia(type, args, xyqJobId, config, saveTaskData, signal, selected.draft ? { stage: "draft" } : {});
}

// 仅对本次进程完整观察到的个人任务取余额差；并发或团队共用余额无法归因。
const activeQueries = new Set<{ overlap: boolean }>();
async function personalBalance(config: XyqConfig, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(4000);
  try {
    return await xyqBalance(config, signal ? AbortSignal.any([signal, timeout]) : timeout);
  } catch { /* 查询失败不能改变生成和结果交付。 */ }
}

async function measurePersonalUsage(config: XyqConfig | undefined, signal: AbortSignal | undefined, run: () => Promise<MediaAsset[]>) {
  if (config && config.teamId !== "0") return run();
  for (const query of activeQueries) query.overlap = true;
  const query = { overlap: activeQueries.size > 0 };
  activeQueries.add(query);
  try {
    if (!config) return await run(); // 复查只让重叠区间失效，不重新采样。
    const before = query.overlap ? undefined : await personalBalance(config, signal);
    const assets = await run();
    if (!query.overlap && before !== undefined && !consumptionPatch(assets).consumption) {
      const after = await personalBalance(config, signal);
      if (!query.overlap && after !== undefined) recordBalanceEstimate(assets, Number((before - after).toFixed(6)));
    }
    return assets;
  } finally { activeQueries.delete(query); }
}

async function submitXyqMedia(type: "image" | "video", args: string[], xyqJobId: string, config: XyqConfig,
  saveTaskData: (data: ProviderTaskData) => Promise<void>, signal?: AbortSignal,
  draft: Pick<z.infer<typeof taskSchema>, "stage" | "draftTaskId" | "draftSourceJobId"> = {}) {
  return measurePersonalUsage(config, signal, async () => {
    const task = { xyqJobId, credentialId: credentialId(config), teamId: config.teamId, type, phase: "submitting" as "submitting" | "accepted", ...draft };
    let submission: z.infer<typeof taskSchema> = task;
    const accepted = await withXyqSubmission(config, async current => {
      signal?.throwIfAborted();
      let requestedThreadId = reusableXyqThread(current);
      const submitting = { ...task, ...(requestedThreadId ? { requestedThreadId } : {}) };
      submission = submitting;
      await saveTaskData(submitting);
      let result: Record<string, any>;
      try { result = await callXyq([...args, ...(requestedThreadId ? ["--thread-id", requestedThreadId] : [])], config, signal); }
      catch (error) {
        if (!requestedThreadId || (error as { code?: string }).code !== "XYQ_THREAD_INVALID") throw error;
        // 服务端明确拒绝无效会话且尚未接单时，才允许去掉 ID 新建；其余错误保留原任务状态。
        requestedThreadId = "";
        delete submitting.requestedThreadId;
        await saveTaskData(submitting);
        result = await callXyq(args, config, signal);
      }
      const threadId = idSchema.parse(result.thread_id), runId = idSchema.parse(result.run_id);
      const accepted = { ...submitting, phase: "accepted", threadId, runId, ...(safeLink(result.web_thread_link) ? { webThreadLink: safeLink(result.web_thread_link)! } : {}) };
      await saveTaskData(accepted);
      if (String(result.team_id) !== config.teamId) throw new Error("小云雀接单空间与设置不一致，请核对原任务");
      await rememberXyqThread(threadId, current);
      // 服务端若为不可复用的 ID 建立了新会话，继续查询已接单的原 run，并以实际 ID 回填；绝不再次提交。
      return accepted;
    }).catch(async error => {
      if (!["XYQ_REQUEST_REJECTED", "XYQ_THREAD_INVALID"].includes((error as { code?: string }).code ?? "")) throw error;
      await saveTaskData({ ...submission, phase: "rejected", failureMessage: safeXyqMessage(error.message, config) });
      throw Object.assign(error, { code: "MEDIA_TASK_FAILED" });
    });
    return collectXyqMedia(accepted, signal, saveTaskData);
  });
}

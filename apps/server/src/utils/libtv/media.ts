import { withConsumption } from "@/utils/media/consumption";
import { measureLibTv, trackLibTv } from "./balance";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { unlink, writeFile } from "@toonflow/file";
import type { ProviderTaskData, ProviderTools } from "@toonflow/providers";
import { z } from "zod";
import conf from "@/utils/conf";
import { outputUrl } from "./output";
import { libtvCatalog } from "./catalog";
import { callLibTv, libtvDirectory } from "./cli";

type Generate = ProviderTools["libtv"]["generate"];
type Request = Parameters<Generate>[1];
type Image = NonNullable<Request["images"]>[number];
const receipt = z.strictObject({ project: z.uuid(), node: z.string().regex(/^myDream-[a-f0-9-]{36}$/), type: z.enum(["image", "video", "audio"]) });

async function upload(image: Image, project: string, node: string, signal?: AbortSignal) {
  const ext = new Map([["image/png", "png"], ["image/jpeg", "jpg"], ["image/webp", "webp"]]).get(image.mimeType ?? "");
  if (!ext || image.type !== "base64") throw new Error("LibTV 参考图仅支持本地 PNG、JPEG 或 WebP");
  const file = join(libtvDirectory, node + "." + ext);
  await writeFile(file, Buffer.from(image.data, "base64"), { flag: "wx", mode: 0o600 });
  try {
    await callLibTv(["upload", node, "-p", project, "-t", "image", "--resource", file], signal, 120000);
  } finally { await unlink(file); }
}

// 复查只查询原节点，绝不再执行 --run。
export async function resumeLibTv(data: ProviderTaskData, signal?: AbortSignal): ReturnType<Generate> {
  return trackLibTv(() => collectCli(data, signal));
}

async function collectCli(data: ProviderTaskData, signal?: AbortSignal): ReturnType<Generate> {
  const { project, node, type } = receipt.parse(data);
  const output = await callLibTv(["node", node, "-p", project], signal);
  const rows = output.trim().split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
  for (const row of rows) {
    const value = row.node?.data ?? row.data ?? row.node ?? row;
    if (value.taskInfo?.loading === true) continue;
    const url = outputUrl(value.originalUrl, type) ?? outputUrl(value.url, type) ?? outputUrl(value.results?.at?.(-1), type) ?? outputUrl(value, type);
    if (url) return withConsumption([{ type: "url" as const, url, mediaType: type }], value.taskInfo, value);
  }
  throw new Error("LibTV 暂未返回文件，请在云端确认后复查任务，勿重复提交");
}

export async function generateLibTv(type: Parameters<Generate>[0], request: Request,
  save?: (data: ProviderTaskData) => Promise<void>, signal?: AbortSignal): ReturnType<Generate> {
  const parsed = z.uuid().safeParse(conf.get("settings", {}).libtvProjectId);
  if (!parsed.success) throw new Error("请在设置 → 媒体模型 → LibTV 中授权并指定目标项目 ID");
  const project = parsed.data;
  const entry = (await libtvCatalog()).entries.find(item => item.model.type === type && item.model.id === request.model);
  if (!entry) throw new Error("LibTV 模型已变化，请重新同步并选择");
  const { model, fields } = entry;
  const node = "myDream-" + randomUUID();
  const prompt = "text" in request ? request.text : request.prompt;
  if (!prompt?.trim()) throw new Error("请输入提示词");
  const args = ["node", "create", node, "-p", project, "-t", type, "--prompt", prompt, "-s", "model=" + model.label];
  const set = (key: string, value?: string | number) => {
    if (value == null || value === "") return;
    if (fields[key]?.length && !fields[key].includes(String(value))) throw new Error("LibTV 模型不支持所选参数：" + key);
    args.push("-s", key + "=" + value);
  };
  const images = [...(request.images ?? [])];
  if ("firstFrame" in request && request.firstFrame) images.unshift(request.firstFrame);
  if (images.length > 1 || ("lastFrame" in request && request.lastFrame) || ("videos" in request && request.videos?.length)
    || ("audios" in request && request.audios?.length)) throw new Error("此 LibTV 渠道暂不支持多素材、尾帧、视频或音频参考");
  if (type === "audio") {
    if (images.length || ("voice" in request && request.voice)) throw new Error("LibTV 当前仅支持自动音色或文本生成配乐");
    if (model.audioPurpose === "music") set("instrumental", 1);
    if ("language" in request && fields.language) set("language", request.language === "zh-CN" ? "zh" : request.language);
    if ("format" in request && fields.format) set("format", request.format);
    if ("sampleRate" in request && fields.sampleRate) set("sampleRate", request.sampleRate);
  } else {
    if (!model.mode?.includes(images.length ? "singleImage" : "text")) throw new Error("请按模型要求调整参考图");
    if ("ratio" in request && (type === "image" || !images.length)) {
      if (fields.ratio_t2v) set("ratio_t2v", request.ratio);
      else if (fields.ratio) set("ratio", request.ratio);
    }
    if (type === "video") {
      set("modeType", images.length ? "singleImage2video" : "text2video");
      if ("duration" in request && request.duration !== undefined) {
        if (!model.durationResolutionMap?.[0]?.duration.includes(request.duration)) throw new Error("不支持所选时长");
        set("duration", request.duration);
      }
      if ("resolution" in request) set("resolution", request.resolution);
      if (model.audio === "optional" && "generateAudio" in request && request.generateAudio != null) set("enableSound", request.generateAudio ? "on" : "off");
    } else if ("size" in request) {
      if (fields.resolution?.length) set("resolution", request.size);
      else if (fields.quality?.length) set("quality", request.size);
    }
  }
  const identity = (value: string) => {
    try {
      const info = JSON.parse(value);
      return { nickname: info.user?.nickname, userUuid: info.user?.uuid, userId: info.user?.id, activeTeamId: info.teamId };
    } catch { return undefined; }
  };
  const account = identity(await callLibTv(["account", "info"], signal));
  if (images[0]) {
    const ref = "myDream-" + randomUUID();
    await upload(images[0], project, ref, signal);
    args.push("--left", ref);
  }
  await callLibTv(args, signal, 60000);
  const data = { node, project, type };
  await save?.(data);
  return measureLibTv(account, async () => identity(await callLibTv(["account", "info"], signal, 4500)), signal, async () => {
    await callLibTv(["node", node, "-p", project, "--run"], signal, 1800000);
    return collectCli(data, signal);
  });
}

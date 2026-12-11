import axios from "axios";
import { actualPlatform } from "./platform";
import { getMediaMimeType } from "@toonflow/node-shared/mediaTypes";

export const audioClipboardCommand = /^toonflow:paste-audio:/;

export async function copyAudioAsset(path: string, name: string) {
  if (actualPlatform.isRemoteConnection || actualPlatform.isMobile) throw new Error("当前连接不支持复制本机音频文件，请下载后使用");
  const { data } = await axios.post<{ code: number; message: string }>("/api/assets/copyToClipboard", { path, name }, { headers: { "x-toonflow-workspace": "1" } });
  if (data.code !== 200) throw new Error(data.message || "复制音频失败");
}

export async function readClipboardAudio(text: string, signal?: AbortSignal) {
  if (!audioClipboardCommand.test(text)) return;
  if (text.length > 16384) throw new Error("音频剪贴数据格式错误，请重新复制");
  let value: { path: string; name: string };
  try { value = JSON.parse(text.replace(audioClipboardCommand, "")); }
  catch { throw new Error("音频剪贴数据格式错误，请重新复制"); }
  if (!value || typeof value.path !== "string" || !value.path || value.path.length > 4096
    || typeof value.name !== "string" || !value.name || value.name.length > 300) throw new Error("音频剪贴数据格式错误，请重新复制");
  const mimeType = getMediaMimeType({ name: value.path, type: "" });
  if (!mimeType.startsWith("audio/")) throw new Error("剪贴板中的素材不是音频");
  const { data } = await axios.get<ArrayBuffer>("/api/assets/read", { params: { path: value.path }, responseType: "arraybuffer", signal });
  if (!data.byteLength || data.byteLength > 100 * 1024 * 1024) throw new Error("音频不能为空且不能超过 100 MB");
  return new File([data], value.name.replace(/[\\/]/g, "_"), { type: mimeType });
}

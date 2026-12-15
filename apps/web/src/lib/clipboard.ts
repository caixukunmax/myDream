import axios from "axios";
import { ElMessage } from "element-plus";
import { actualPlatform } from "./platform";

const headers = { "x-toonflow-desktop": "1" };

export async function readClipboardText(): Promise<string> {
  if (!actualPlatform.isDesktop) return navigator.clipboard.readText();
  const { data } = await axios.post<{ code: number; data: { text: string }; message: string }>("/api/desktop/clipboard/read", {}, { headers });
  if (data.code !== 200) throw new Error(data.message || "读取剪贴板失败");
  return data.data.text;
}

export async function readClipboardImage(): Promise<Blob | null> {
  if (actualPlatform.isDesktop) {
    const { data } = await axios.post<{ code: number; data: { image: string | null }; message: string }>("/api/desktop/clipboard/read", { format: "image" }, { headers });
    if (data.code !== 200) throw new Error(data.message || "读取剪贴板图片失败");
    if (!data.data.image) return null;
    const binary = atob(data.data.image);
    return new Blob([Uint8Array.from(binary, (char) => char.charCodeAt(0))], { type: "image/png" });
  }
  if (!navigator.clipboard?.read) throw new Error("当前环境不支持读取剪贴板图片");
  for (const item of await navigator.clipboard.read()) {
    const imageType = item.types.find((type) => type.startsWith("image/"));
    if (imageType) return item.getType(imageType);
  }
  return null;
}

function clipboardFile(type: string, base64: string, name: string) {
  const binary = atob(base64);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new File([bytes], name, { type });
}

export function getClipboardFiles(event: ClipboardEvent, textToFile?: (text: string) => File | undefined): Promise<File[]> | undefined {
  const transfer = event.clipboardData;
  const files = Array.from(transfer?.files ?? []);
  if (!files.length) {
    for (const item of Array.from(transfer?.items ?? [])) {
      const file = item.kind === "file" ? item.getAsFile() : null;
      if (file) files.push(file);
    }
  }
  if (files.length) return Promise.resolve(files);
  const text = transfer?.getData("text/plain") ?? "";
  if (text) {
    const file = textToFile?.(text);
    if (file) return Promise.resolve([file]);
  } else if (event.isTrusted && actualPlatform.isDesktop) {
    // 部分桌面 WebView 不在粘贴事件中提供图片，交给原生剪贴板读取。
    return readClipboardFiles();
  }
}

type clipboardResult =
  | { sequence?: undefined; files: { name: string; mimeType: string; data: string }[] }
  | { sequence: number; skipped: number; files: { name: string; mimeType: string; index: number }[] };

export async function readClipboardFiles(signal?: AbortSignal): Promise<File[]> {
  if (actualPlatform.isDesktop) {
    const url = "/api/desktop/clipboard/read";
    const { data } = await axios.post<{ code: number; data: clipboardResult; message: string }>(
      url, { format: "files", binary: true }, { headers, signal }
    );
    if (data.code !== 200) throw new Error(data.message || "读取剪贴板文件失败");
    const result = data.data;
    if (result.sequence === undefined) return result.files.map(file => clipboardFile(file.mimeType, file.data, file.name));
    if (!result.files.length) throw new Error("复制的文件中没有支持的图片、视频或音频");
    // 逐个接收 Blob，避免将整批视频同时编码、解析成 Base64 字符串。
    const files: File[] = [];
    let skipped = result.skipped;
    for (const { index, name, mimeType } of result.files) {
      try {
        const response = await axios.post<Blob>(url, { format: "file", sequence: result.sequence, index }, {
          headers, signal, responseType: "blob",
        });
        if (!response.data.size) throw new Error("文件为空");
        files.push(new File([response.data], name, { type: mimeType }));
      } catch (error) {
        signal?.throwIfAborted();
        if (axios.isAxiosError(error) && error.response?.status === 409) throw new Error("剪贴板内容已改变，请重新复制");
        skipped++;
      }
    }
    if (!files.length) throw new Error("无法读取复制的媒体文件，请确认文件可用后重新复制");
    if (skipped) ElMessage.warning(`已跳过 ${skipped} 个不支持或无法读取的文件`);
    return files;
  }
  if (!navigator.clipboard?.read) throw new Error("当前环境不支持读取剪贴板文件");
  const files: File[] = [];
  for (const item of await navigator.clipboard.read()) {
    for (const type of item.types.filter(type => /^(image|audio|video)\//.test(type))) {
      const extension = type.split("/")[1]?.replace(/[^a-z0-9]/gi, "") || "bin";
      files.push(new File([await item.getType(type)], "pasted-media-" + (files.length + 1) + "." + extension, { type }));
    }
  }
  return files;
}

function blobBase64(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error ?? new Error("图片读取失败"));
    reader.readAsDataURL(blob);
  });
}

export async function imagePngBlob(image: Blob) {
  if (image.type === "image/png") return image;
  const bitmap = await createImageBitmap(image);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("当前环境无法处理图片");
    context.drawImage(bitmap, 0, 0);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("图片转换失败")), "image/png"));
  } finally {
    bitmap.close();
  }
}

export async function copyPreviewImage(image: Promise<Blob>): Promise<"file" | "image"> {
  const png = image.then(imagePngBlob);
  if (actualPlatform.isLocalDesktop && actualPlatform.isWindows) {
    const base64 = await blobBase64(await png);
    try {
      const { data } = await axios.post("/api/desktop/clipboard/write", { format: "imageFile", image: base64 }, { headers });
      if (data.code === 200 && data.data?.asFile) return "file";
    } catch {
      // 旧版桌面后端或系统文件剪贴板不可用时，仍可复制像素。
    }
  }
  if ((!actualPlatform.isDesktop || actualPlatform.isWindows) && navigator.clipboard?.write && typeof ClipboardItem !== "undefined") {
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
      return "image";
    } catch (error) {
      if (!actualPlatform.isDesktop) {
        await png;
        throw error;
      }
    }
  }
  await writeClipboardImage(await png);
  return "image";
}

export async function writeClipboardImage(image: Blob): Promise<void> {
  if (actualPlatform.isDesktop) {
    const { data } = await axios.post<{ code: number; message: string }>("/api/desktop/clipboard/write", {
      format: "image",
      image: await blobBase64(image),
    }, { headers });
    if (data.code !== 200) throw new Error(data.message || "写入剪贴板图片失败");
    return;
  }
  if (!navigator.clipboard?.write) throw new Error("当前环境不支持写入剪贴板图片");
  await navigator.clipboard.write([new ClipboardItem({ "image/png": await imagePngBlob(image) })]);
}
export async function writeClipboardText(text: string): Promise<void> {
  if (!actualPlatform.isDesktop) return navigator.clipboard.writeText(text);
  const { data } = await axios.post<{ code: number; message: string }>("/api/desktop/clipboard/write", { text }, { headers });
  if (data.code !== 200) throw new Error(data.message || "写入剪贴板失败");
}

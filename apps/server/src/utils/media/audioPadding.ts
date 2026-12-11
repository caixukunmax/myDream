import { spawn } from "node:child_process";
import { prepareWorkspaceFfmpeg } from "@/utils/ffmpeg";

function run(binary: string, args: string[], bytes: Buffer, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const child = spawn(binary, args, { signal, timeout: 60000, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0, detail = "", failure: Error | undefined;
    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 100 * 1024 * 1024) { failure = new Error("补静音后音频超过 100 MB"); child.kill(); }
      else chunks.push(chunk);
    });
    child.stderr.on("data", chunk => { detail = (detail + chunk.toString()).slice(-1024); });
    child.once("error", error => { failure = error; });
    child.stdin.on("error", error => { if ((error as NodeJS.ErrnoException).code !== "EPIPE") failure = error; });
    child.once("close", code => {
      if (signal?.aborted) reject(signal.reason);
      else if (failure || code !== 0) reject(failure ?? new Error(`补静音失败：${detail || code}`));
      else resolve(Buffer.concat(chunks));
    });
    child.stdin.end(bytes);
  });
}

export async function padAudio(input: Uint8Array, mimeType: string, seconds: number, signal?: AbortSignal) {
  const bytes = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  if (!Number.isFinite(seconds) || seconds < 0 || seconds > 600) throw new Error("补静音目标需为 0–600 秒");
  if (!seconds) return { bytes, mimeType };
  // 常用 PCM WAV 直接追加零采样，保持已有声音字节不变，也不依赖 FFmpeg。
  if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WAVE") {
    let format = 0, rate = 0, align = 0, bits = 0, dataOffset = 0, dataSize = 0;
    for (let offset = 12; offset + 8 <= bytes.length;) {
      const size = bytes.readUInt32LE(offset + 4), start = offset + 8;
      if (start + size > bytes.length) break;
      const id = bytes.toString("ascii", offset, offset + 4);
      if (id === "fmt " && size >= 16) {
        format = bytes.readUInt16LE(start); rate = bytes.readUInt32LE(start + 4);
        align = bytes.readUInt16LE(start + 12); bits = bytes.readUInt16LE(start + 14);
      }
      if (id === "data") { dataOffset = start; dataSize = size; }
      offset = start + size + (size % 2);
    }
    if ([1, 3].includes(format) && rate && align && dataOffset && dataSize % align === 0) {
      const target = Math.ceil(seconds * rate) * align;
      if (dataSize >= target) return { bytes, mimeType };
      const suffix = dataOffset + dataSize + (dataSize % 2);
      const length = bytes.length - dataSize - (dataSize % 2) + target + (target % 2);
      if (length > 100 * 1024 * 1024) throw new Error("补静音后音频超过 100 MB");
      const result = Buffer.alloc(length);
      bytes.copy(result, 0, 0, dataOffset + dataSize);
      if (format === 1 && bits === 8) result.fill(128, dataOffset + dataSize, dataOffset + target);
      bytes.copy(result, dataOffset + target + (target % 2), suffix);
      result.writeUInt32LE(result.length - 8, 4);
      result.writeUInt32LE(target, dataOffset - 4);
      return { bytes: result, mimeType: "audio/wav" };
    }
  }
  if (["audio/pcm", "audio/x-pcm", "audio/l16", "audio/l24"].includes(mimeType)) {
    throw new Error("裸 PCM 无法自动确认采样格式，请选择 WAV 输出后使用自动补静音");
  }
  const tools = await prepareWorkspaceFfmpeg(signal);
  const media = await run(tools.ffprobe, ["-v", "error", "-protocol_whitelist", "pipe", "-i", "pipe:0", "-select_streams", "a:0", "-show_entries", "format=duration:stream=duration:packet=duration_time", "-of", "json"], bytes, signal);
  const probe = JSON.parse(media.toString()) as { format?: { duration?: string }; streams?: { duration?: string }[]; packets?: { duration_time?: string }[] };
  const duration = Number(probe.format?.duration ?? probe.streams?.find(item => Number(item.duration) > 0)?.duration
    ?? probe.packets?.reduce((sum, packet) => sum + (Number(packet.duration_time) || 0), 0));
  if (Number.isFinite(duration) && duration >= seconds) return { bytes, mimeType };
  const result = await run(tools.ffmpeg, ["-v", "error", "-nostdin", "-protocol_whitelist", "pipe", "-i", "pipe:0", "-map", "0:a:0", "-af", `apad=whole_dur=${seconds}`, "-c:a", "pcm_s16le", "-f", "wav", "pipe:1"], bytes, signal);
  // 管道 WAV 的长度字段为未知值；修正为实际字节数，便于播放器准确读取补齐后的时长。
  if (result.toString("ascii", 0, 4) === "RIFF") {
    result.writeUInt32LE(result.length - 8, 4);
    for (let offset = 12; offset + 8 <= result.length;) {
      const size = result.readUInt32LE(offset + 4);
      if (result.toString("ascii", offset, offset + 4) === "data") { result.writeUInt32LE(result.length - offset - 8, offset + 4); break; }
      offset += 8 + size + (size % 2);
    }
  }
  return { bytes: result, mimeType: "audio/wav" };
}

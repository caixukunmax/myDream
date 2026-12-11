import { computed, onScopeDispose, ref, type Ref } from "vue";
import { useNode } from "@vue-flow/core";
import { useNodeFiles } from "@toonflow/nodes-scaffold/workspaceFiles";
import { useNodeFfmpeg } from "@toonflow/nodes-scaffold/nodeFfmpeg";
import type { NodeMediaValue } from "@toonflow/nodes-scaffold/values";
import { getPcmOptions, isPcmMimeType, type PcmOptions } from "./pcmPreview";
import { probeMedia, runCommand } from "./mediaCommands";

const storageKey = "toonflow.audioPadding.v1";
type PaddingSettings = { enabled: boolean; seconds: number };
function readSettings(): PaddingSettings {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? "null");
    if (typeof value?.enabled === "boolean" && typeof value.seconds === "number" && Number.isFinite(value.seconds)
      && value.seconds >= 0.1 && value.seconds <= 600) return { enabled: value.enabled, seconds: value.seconds };
  } catch { /* 无效或不可用的本地存储不阻止打开节点。 */ }
  return { enabled: true, seconds: 2 };
}
// 音频节点与音频生成节点各自构建为 UMD，共享同一个状态，避免各自缓存旧值。
const settingsKey = Symbol.for("toonflow.audioPadding.v1");
const host = globalThis as typeof globalThis & { [settingsKey]?: Ref<PaddingSettings> };
const settings = host[settingsKey] ??= ref(readSettings());

export function useAudioPaddingSettings() {
  const refresh = (event: StorageEvent) => { if (event.key === storageKey || event.key === null) settings.value = readSettings(); };
  window.addEventListener("storage", refresh);
  onScopeDispose(() => window.removeEventListener("storage", refresh));
  const update = (next: PaddingSettings) => {
    if (!Number.isFinite(next.seconds) || next.seconds < 0.1 || next.seconds > 600) throw new Error("目标时长需为 0.1–600 秒");
    localStorage.setItem(storageKey, JSON.stringify(next));
    settings.value = next;
  };
  return {
    enabled: computed({ get: () => settings.value.enabled, set: value => update({ ...settings.value, enabled: value }) }),
    seconds: computed({ get: () => settings.value.seconds, set: value => update({ ...settings.value, seconds: value }) }),
    minimumDuration: computed(() => settings.value.enabled ? settings.value.seconds : 0),
  };
}

export function useAudioPadding() {
  const { id } = useNode();
  const files = useNodeFiles();
  const ffmpeg = useNodeFfmpeg();
  const { minimumDuration, seconds } = useAudioPaddingSettings();
  const lifetime = new AbortController();
  onScopeDispose(() => lifetime.abort());
  async function padFile(source: NodeMediaValue, seconds = minimumDuration.value, pcm?: Partial<PcmOptions>, signal?: AbortSignal) {
    if (!seconds) return source;
    const waiting = signal ? AbortSignal.any([lifetime.signal, signal]) : lifetime.signal;
    waiting.throwIfAborted();
    const workspace = files.getWorkspaceFiles();
    const raw = isPcmMimeType(source.mimeType);
    const options = raw ? getPcmOptions(pcm ?? {}) : undefined;
    if (raw && !options) throw new Error("请先填写裸 PCM 的采样率、声道数和采样格式，或使用 WAV 音频");
    const factory = await ffmpeg(waiting);
    const inputOptions = options ? ["-f", options.format, "-sample_rate", String(options.sampleRate), "-channels", String(options.channels)] : [];
    const command = factory(source.url);
    const cancel = () => command.kill();
    waiting.addEventListener("abort", cancel, { once: true });
    const media = await new Promise<Awaited<ReturnType<typeof probeMedia>>>((resolve, reject) => {
      command.ffprobe({ options: inputOptions }, (error, data) => {
        if (waiting.aborted) reject(waiting.reason);
        else if (error) reject(error);
        else resolve(data);
      });
    }).finally(() => waiting.removeEventListener("abort", cancel));
    const stream = media.streams.find(item => item.codec_type === "audio");
    if (!stream) throw new Error("未找到有效音轨");
    const duration = Number(stream.duration ?? media.format.duration);
    if (!Number.isFinite(duration) || duration <= 0) throw new Error("无法确认音频时长，未修改音频");
    if (duration >= seconds) return source;
    for (const directory of ["assets", `assets/${id}`]) {
      await workspace.mkdir(directory).catch((error: { response?: { data?: { data?: { code?: string } } } }) => {
        if (error.response?.data?.data?.code !== "EEXIST") throw error;
      });
    }
    const path = `assets/${id}/audioPadded${crypto.randomUUID().replaceAll("-", "")}.wav`;
    const process = factory(source.url).inputOptions(inputOptions).output(path).noVideo().audioCodec("pcm_s16le")
      .audioFilters(`apad=whole_dur=${seconds}`).format("wav");
    await runCommand(process, waiting);
    const result = await probeMedia(factory, path, waiting);
    const actual = Number(result.format.duration);
    if (!Number.isFinite(actual) || actual + 0.000001 < seconds) throw new Error("补静音后的时长校验失败，保留原音频");
    return { url: path, mimeType: "audio/wav" };
  }
  return { minimumDuration, seconds, padFile };
}

import { ref } from "vue";

export type LibraryVoice = {
  id: string;
  name: string;
  lang: string;
  gender: string;
  age: string;
  group: string;
  tone: string;
  file: string;
  format: string;
  bytes: number;
  duration: number | null;
  origin: string;
  source: string;
  license: string;
  originalFile: string;
  originalPath: string;
  sha256: string;
};
type VoiceCatalog = { schemaVersion: number; source: string; total: number; voices: LibraryVoice[] };
const voices = ref<LibraryVoice[]>([]);
const loading = ref(false), error = ref("");
let pending: Promise<void> | undefined;

export function voiceAssetUrl(file: string, download = false) {
  return `/api/assets/read?path=${encodeURIComponent(`voiceLibrary/${file}`)}${download ? "&download=true" : ""}`;
}
async function load() {
  if (pending) return pending;
  if (voices.value.length && !error.value) return;
  loading.value = true;
  error.value = "";
  pending = (async () => {
    const response = await fetch(voiceAssetUrl("catalog.json"));
    if (!response.ok) throw new Error("无法读取音色库，请确认音色素材仍在全局素材目录中");
    const value = await response.json() as VoiceCatalog;
    if (!value || value.schemaVersion !== 1 || !Array.isArray(value.voices) || value.voices.length > 10000
      || value.total !== value.voices.length || new Set(value.voices.map(item => item?.id)).size !== value.voices.length) throw new Error("音色目录格式无效");
    for (const item of value.voices) {
      if (!item || typeof item !== "object"
        || !["id", "name", "lang", "gender", "age", "group", "tone", "file", "format", "origin", "source", "license", "originalFile", "originalPath", "sha256"].every(key => typeof item[key as keyof LibraryVoice] === "string" && String(item[key as keyof LibraryVoice]).length <= 4096)
        || !item.id || !item.name || !/^media\/voice[a-f0-9]{64}\.(wav|mp3|m4a|flac)$/.test(item.file)
        || !Number.isSafeInteger(item.bytes) || item.bytes < 1 || !(item.duration === null || Number.isFinite(item.duration) && item.duration > 0)) throw new Error("音色条目格式无效");
    }
    voices.value = value.voices;
  })().catch(cause => { error.value = cause instanceof Error ? cause.message : "读取音色库失败"; })
    .finally(() => { loading.value = false; pending = undefined; });
  return pending;
}
export function useVoiceLibraryStore() { return { voices, loading, error, load }; }

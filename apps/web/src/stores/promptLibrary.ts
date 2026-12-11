import { computed, ref } from "vue";
import { builtInPromptPresets, readPromptPresets, promptPresetsKey } from "@toonflow/node-text/promptPresets";
import type { PromptLibraryKind } from "@toonflow/node-shared/promptLibrary";
import { settings, settingsStorage, saveSettings } from "./settings";

export type LibraryPrompt = {
  id: string;
  title: string;
  prompt: string;
  kind: PromptLibraryKind;
  category: string;
  description?: string;
  tags: string[];
  coverUrl?: string;
  referenceImageUrls?: string[];
  videoUrl?: string;
  model?: string;
  duration?: string;
  author?: string;
  sourceUrl?: string;
  sourceId?: string;
  readOnly?: boolean;
  legacyId?: string;
};
const catalog = ref<LibraryPrompt[]>([]);
const loading = ref(false);
const error = ref("");
let pending: Promise<void> | undefined;
const kinds = ["text", "image", "video", "audio"];

function parseItem(value: unknown): LibraryPrompt {
  const item = value as LibraryPrompt;
  if (!item || typeof item !== "object" || typeof item.id !== "string" || !item.id || item.id.length > 160
    || typeof item.title !== "string" || !item.title.trim() || item.title.length > 300
    || typeof item.prompt !== "string" || !item.prompt.trim() || item.prompt.length > 50000
    || !kinds.includes(item.kind) || typeof item.category !== "string" || item.category.length > 100
    || !Array.isArray(item.tags) || item.tags.length > 50 || !item.tags.every(tag => typeof tag === "string" && tag.length <= 100)) throw new Error("提示词条目格式无效");
  return item;
}
function saved() {
  const stores = settings.value.stores as Record<string, unknown> | undefined;
  const value = stores?.promptLibrary as { items?: unknown[]; favorites?: string[] } | undefined;
  if (value && (!Array.isArray(value.items) || value.items.length > 500 || !Array.isArray(value.favorites)
    || value.favorites.length > 5000 || !value.favorites.every(id => typeof id === "string"))) throw new Error("提示词库设置格式无效");
  return { items: (value?.items ?? []).map(parseItem), favorites: value?.favorites ?? [] };
}
const state = computed<{ items: LibraryPrompt[]; favorites: string[]; error: string }>(() => {
  try {
    const custom = saved();
    const legacy: LibraryPrompt[] = readPromptPresets(settingsStorage.getItem(promptPresetsKey)).map(item => ({
      id: `legacy:${item.id}`, legacyId: item.id, title: item.label, prompt: item.prompt,
      kind: "text" as const, category: "我的文本模板", tags: [],
    }));
    const builtIn: LibraryPrompt[] = builtInPromptPresets.map(item => ({ id: `builtin:${item.id}`, title: item.label, prompt: item.prompt,
      kind: "text" as const, category: "内置资产模板", tags: ["资产提取"], readOnly: true }));
    return { items: [...catalog.value, ...builtIn, ...legacy, ...custom.items], favorites: custom.favorites, error: "" };
  } catch (cause) { return { items: catalog.value, favorites: [] as string[], error: cause instanceof Error ? cause.message : "读取提示词失败" }; }
});

async function load() {
  if (pending) return pending;
  if (catalog.value.length && !error.value) return;
  loading.value = true;
  error.value = "";
  pending = (async () => {
    const sources = await Promise.allSettled(["catalog.json", "frameworkCatalog.json"].map(async name => {
      const response = await fetch(`${import.meta.env.BASE_URL}promptLibrary/${name}`);
      if (!response.ok) throw new Error("无法读取内置提示词，请重试");
      const value: unknown = await response.json();
      if (!Array.isArray(value) || value.length > 5000) throw new Error("提示词目录格式无效");
      return value.map(parseItem);
    }));
    const items = sources.flatMap(source => source.status === "fulfilled" ? source.value : []);
    if (!items.length) throw new Error("无法读取提示词目录，请重试");
    if (new Set(items.map(item => item.id)).size !== items.length) throw new Error("提示词 ID 重复");
    catalog.value = items.map(item => ({ ...item, readOnly: true }));
    if (sources.some(source => source.status === "rejected")) error.value = "部分提示词来源未能读取，已保留可用内容，可点击重试";
  })().catch(cause => { error.value = cause instanceof Error ? cause.message : "读取失败"; })
    .finally(() => { loading.value = false; pending = undefined; });
  return pending;
}
async function toggleFavorite(id: string) {
  await saveSettings(current => {
    const value = saved();
    const favorites = value.favorites.includes(id) ? value.favorites.filter(item => item !== id) : [...value.favorites, id];
    return { stores: { ...(current.stores as Record<string, unknown> | undefined), promptLibrary: { ...value, favorites } } };
  });
}
async function save(item: LibraryPrompt) {
  parseItem(item);
  let savedId = item.id;
  await saveSettings(current => {
    const value = saved();
    if (item.legacyId || item.kind === "text") {
      const presets = readPromptPresets(settingsStorage.getItem(promptPresetsKey));
      if (item.kind !== "text" || item.legacyId && !presets.some(preset => preset.id === item.legacyId)) throw new Error("原文本模板已变化，请重新打开");
      const id = item.legacyId || item.id;
      const preset = { id, label: item.title.trim(), prompt: item.prompt.trim(), nodeType: "textNode" as const };
      const next = presets.some(entry => entry.id === id) ? presets.map(entry => entry.id === id ? preset : entry) : [...presets, preset];
      readPromptPresets(JSON.stringify(next));
      savedId = `legacy:${id}`;
      value.items = value.items.filter(entry => entry.id !== item.id);
      value.favorites = value.favorites.map(entry => entry === item.id ? savedId : entry);
      return { stores: { ...(current.stores as Record<string, unknown> | undefined), [promptPresetsKey]: next, promptLibrary: value } };
    }
    const clean: LibraryPrompt = { id: item.id, title: item.title.trim(), prompt: item.prompt.trim(), kind: item.kind,
      category: "我的提示词", tags: item.tags, description: item.description ?? "", coverUrl: item.coverUrl,
      referenceImageUrls: item.referenceImageUrls, videoUrl: item.videoUrl, model: item.model, duration: item.duration };
    if (item.author) clean.author = item.author;
    if (item.sourceUrl) clean.sourceUrl = item.sourceUrl;
    if (item.sourceId) clean.sourceId = item.sourceId;
    if (value.items.some(entry => entry.id === clean.id)) value.items = value.items.map(entry => entry.id === clean.id ? clean : entry);
    else value.items.push(clean);
    if (value.items.length > 500) throw new Error("自定义提示词最多保存 500 条");
    return { stores: { ...(current.stores as Record<string, unknown> | undefined), promptLibrary: value } };
  });
  return savedId;
}
async function remove(item: LibraryPrompt) {
  if (item.readOnly) throw new Error("内置提示词不能删除，可另存为自己的版本");
  await saveSettings(current => {
    const value = saved();
    value.items = value.items.filter(entry => entry.id !== item.id);
    value.favorites = value.favorites.filter(id => id !== item.id);
    const stores = { ...(current.stores as Record<string, unknown> | undefined), promptLibrary: value };
    if (item.legacyId) return { stores: { ...stores, [promptPresetsKey]: readPromptPresets(settingsStorage.getItem(promptPresetsKey)).filter(entry => entry.id !== item.legacyId) } };
    return { stores };
  });
}
export function usePromptLibraryStore() { return { state, loading, error, load, toggleFavorite, save, remove }; }

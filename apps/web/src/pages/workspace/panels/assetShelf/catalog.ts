import { computed, reactive } from "vue";
import axios from "axios";
import { IconFolder, IconHistory, IconFolderOpen, IconUpload } from "@tabler/icons-vue";
import type { MediaTaskPage } from "@toonflow/server/mediaTasks";
import { getMediaMimeType } from "@toonflow/node-shared/mediaTypes";
import http from "@/lib/http";
import saveFile from "@/lib/saveFile";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import { settings, saveSettings } from "@/stores/settings";
import { readCanvasFiles } from "../canvas/canvasFiles";

export const tabs = [
  { name: "本地资产", icon: IconFolder }, { name: "生成历史", icon: IconHistory },
  { name: "我保存的", icon: IconFolderOpen }, { name: "我上传的", icon: IconUpload },
] as const;
export type Source = typeof tabs[number]["name"];
export const types = ["全部", "图片", "视频", "音频"] as const;
export type Kind = typeof types[number];
export const scopes = ["个人资产", "可灵主体库", "Seedance 合规资产库"];
export const presetTags = ["角色", "场景", "物品", "风格", "音效"];
export const view = reactive({ source: "本地资产" as Source, pinned: false, width: 320, list: false, density: 3, all: false });
export type Item = {
  id: string; directory: string; path: string; name: string; kind: Exclude<Kind, "全部"> | "文件夹";
  at?: number; model?: string; prompt?: string; parameters?: string[]; canvas?: string; node?: string;
};
export type CanvasReader = (directory: string, signal: AbortSignal) => Promise<{ path: string; nodes: { id: string; data?: unknown }[] }[]>;
type Entry = { path: string; name: string; type: "file" | "directory"; children?: Entry[] };
type Index = {
  roots: Record<string, string[]>; ratings: Record<string, number>; tags: string[]; labels: Record<string, string[]>;
  imports?: Record<string, { project: string; at: number }>;
};
function read(current: Record<string, unknown>): Index {
  return (current.stores as { assetShelf?: Index } | undefined)?.assetShelf ?? { roots: {}, ratings: {}, tags: [], labels: {} };
}
export const library = computed(() => read(settings.value));
export async function update(change: (data: Index) => Partial<Index>) {
  await saveSettings(current => {
    const prev = read(current);
    return { stores: { ...(current.stores as object), assetShelf: { ...prev, ...change(prev) } } };
  });
}
export function leaf(path: string) { return path.split(/[\\/]/).filter(Boolean).at(-1) || path; }
export function fileKind(name: string) {
  const mime = getMediaMimeType({ name, type: "" });
  return mime.startsWith("image/") ? "图片" : mime.startsWith("video/") ? "视频" : mime.startsWith("audio/") ? "音频" : undefined;
}
function make(directory: string, path: string, name: string, kind: Item["kind"]): Item {
  return { id: JSON.stringify([directory, path]), directory, path, name, kind };
}
export function root(directory: string) { return make(directory, "", leaf(directory), "文件夹"); }
async function personal(signal: AbortSignal) {
  return (await http<{ entries: Entry[] }>({ method: "GET", url: "/api/assets/list", signal })).entries;
}
export async function personalUploads(projects: Set<string>, signal: AbortSignal) {
  const imports = library.value.imports;
  if (!imports) return [];
  const entries = await personal(signal), items: Item[] = [];
  for (const entry of entries) {
    if (entry.children) entries.push(...entry.children);
    const info = imports[entry.path], kind = fileKind(entry.name);
    if (entry.type === "file" && info && projects.has(info.project) && kind) {
      items.push({ ...make("",entry.path,entry.name,kind), at: info.at });
    }
  }
  return items;
}
export async function browse(directory: string, folder: string, signal: AbortSignal) {
  let entries: Entry[];
  if (directory) entries = (await useWorkspaceFiles(directory).list(folder, signal)).entries;
  else {
    entries = await personal(signal);
    let path = "";
    for (const part of folder.split("/").filter(Boolean)) {
      path = path ? path + "/" + part : part;
      const next = entries.find(item => item.path === path)?.children;
      if (!next) throw new Error("目录不存在，请返回上一级");
      entries = next;
    }
  }
  return entries.flatMap(entry => {
    const kind = entry.type === "directory" ? "文件夹" : fileKind(entry.name);
    return kind ? [make(directory, entry.path, entry.name, kind)] : [];
  });
}
export async function history(directory: string, signal: AbortSignal, warn: () => void) {
  const items: Item[] = [];
  for (let offset = 0; ; offset += 50) {
    const page = await http<MediaTaskPage>({ method: "GET", url: "/api/ai/media/tasks/list", params: { directory, offset, limit: 50 },
      headers: { "x-toonflow-history": "1" }, signal });
    if (page.unreadable) warn();
    const done = page.items.filter(task => task.state === "succeeded" && !task.active && task.resultCount);
    // 旧版桌面没有只读结果字段。仅查询本地列表中已经成功且停止的任务，不查询运行中或中断的任务。
    const legacy = done.filter(task => !task.media);
    if (legacy.length) {
      type Result = { taskId: string; state: string; result?: { data?: { path: string; mimeType: string }[] } };
      const snapshots = await http<Result[]>({ method: "POST", url: "/api/ai/media/tasks/status", signal,
        data: { directory, taskIds: legacy.map(task => task.taskId), resume: false } });
      for (const task of legacy) {
        const files = snapshots.find(row => row.taskId === task.taskId && row.state === "succeeded")?.result?.data;
        if (files) task.media = { files, parameters: [] };
        else warn();
      }
    }
    for (const task of done) for (const file of task.media?.files ?? []) {
      const kind = fileKind(file.path);
      if (kind) items.push({ ...make(directory, file.path, leaf(file.path), kind), at: task.createdAt, model: task.modelId,
        canvas: task.canvasPath, node: task.nodeId, prompt: task.media?.prompt, parameters: task.media?.parameters });
    }
    if (offset + 50 >= page.total) return items;
  }
}
export async function uploads(directory: string, signal: AbortSignal, active?: CanvasReader) {
  const canvases = active ? await active(directory, signal)
    : (await readCanvasFiles(useWorkspaceFiles(directory), "", { signal })).map(c => ({ path: c.id, nodes: c.data.nodes }));
  const items: Item[] = [];
  for (const canvas of canvases) for (const node of canvas.nodes) {
    const upload = (node.data as { assetUpload?: { at: number; path: string; name: string } } | undefined)?.assetUpload;
    if (!upload || typeof upload.path !== "string" || typeof upload.name !== "string" || !Number.isFinite(upload.at)
      || !/^assets\/[^/\\]+\/[^/\\]+$/.test(upload.path)) continue;
    const kind = fileKind(upload.path);
    if (kind) items.push({ ...make(directory, upload.path, leaf(upload.name), kind), at: upload.at, canvas: canvas.path, node: node.id });
  }
  return items;
}
export function globalUrl(path: string) { return "/api/assets/read?path=" + encodeURIComponent(path); }
export async function asFile(item: Item) {
  const data = item.directory ? await useWorkspaceFiles(item.directory).read(item.path)
    : (await axios.get<ArrayBuffer>(globalUrl(item.path), { responseType: "arraybuffer" })).data;
  return new File([data], item.name, { type: getMediaMimeType({ name: item.name, type: "" }) });
}
export async function download(items: Item[]) {
  if (items.length === 1) return saveFile(() => asFile(items[0]!), items[0]!.name);
  return saveFile(async () => {
    const { zipSync } = await import("fflate");
    const parts: Record<string, Uint8Array> = {};
    for (const [i, item] of items.entries()) parts[(i + 1) + " " + leaf(item.name)] = new Uint8Array(await (await asFile(item)).arrayBuffer());
    return new Blob([new Uint8Array(zipSync(parts, { level: 0 }))], { type: "application/zip" });
  }, "资产库批量导出.zip");
}
export async function savePersonal(file: File, folder: string) {
  const path = (folder ? folder + "/" : "") + file.name;
  if (!fileKind(file.name) || file.name !== leaf(file.name)) throw new Error("不支持的文件类型");
  await axios.put("/api/assets/save", file, { params: { path }, headers: { "Content-Type": "application/octet-stream" } });
  return make("", path, file.name, fileKind(file.name)!);
}

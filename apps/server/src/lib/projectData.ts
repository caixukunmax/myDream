import { z } from "zod";

const path = z.string().min(1).max(4096).refine(s => !/[:\\\0]/.test(s) && s.split("/").every(p => p && p !== "." && p !== ".."));
const names = z.array(z.string().max(512));
export const projectDataSchema = z.object({
  name: z.string().trim().min(1).max(4096),
  details: z.object({
    favorite: z.boolean().optional(), folder: z.string().max(512).optional(),
    cover: z.string().max(200000).regex(/^(?:data:image\/(?:webp|png|jpeg);base64,[A-Za-z0-9+/=]+)?$/).optional(),
  }),
  session: z.object({
    canvasIds: z.array(path), activeCanvasId: z.union([path, z.literal("")]),
    selections: z.record(path, names), panel: z.enum(["canvas", "document", "materials", "assets", "tasks"]),
  }).optional(),
  document: z.object({ layout: z.record(z.string(), z.json()), treeWidth: z.number(), tabs: z.array(z.json()) }).optional(),
  assets: z.object({
    folders: z.array(z.union([path, z.literal(".")])),
    ratings: z.record(path, z.number().int().min(0).max(5)),
    labels: z.record(path, names),
    uploads: z.record(path, z.number().nonnegative()),
  }),
});
export type ProjectData = z.infer<typeof projectDataSchema>;
type Entry = { directory: string; name: string };
type Shelf = {
  roots: Record<string, string[]>; ratings: Record<string, number>; labels: Record<string, string[]>; tags: string[];
  imports?: Record<string, { project: string; at: number }>;
};
export type Stores = Record<string, unknown> & {
  "myDream.projectList"?: {
    project?: Entry | null; projectList: Entry[]; removedProjects?: Entry[]; projectDetails?: Record<string, ProjectData["details"]>;
    projectSessions?: Record<string, NonNullable<ProjectData["session"]>>;
  };
  assetShelf?: Shelf;
};

function localPath(directory: string, folder: string) {
  if (directory === folder) return ".";
  const root = directory.replaceAll("\\", "/").replace(/\/$/, "") + "/";
  const value = folder.replaceAll("\\", "/");
  return value.startsWith(root) ? value.slice(root.length) : undefined;
}
function assetPath(id: string, directory: string) {
  try {
    const [base, file] = JSON.parse(id);
    if (typeof base !== "string" || typeof file !== "string" || !file) return;
    const prefix = localPath(directory, base);
    if (prefix) return prefix === "." ? file : prefix + "/" + file;
  } catch { /* 非文件类资产保留在全局库。 */ }
}

export function projectData(stores: Stores, directory: string): ProjectData {
  const projects = stores["myDream.projectList"];
  const shelf = stores.assetShelf;
  const name = projects?.projectList.find(p => p.directory === directory)?.name || directory.split(/[\\/]/).pop() || "未命名项目";
  function relative<T>(map: Record<string, T> = {}) {
    return Object.fromEntries(Object.entries(map).flatMap(([key, value]) => {
      const file = assetPath(key, directory);
      return file ? [[file, value]] : [];
    }));
  }
  return projectDataSchema.parse({
    name, details: projects?.projectDetails?.[directory] ?? {}, session: projects?.projectSessions?.[directory],
    document: stores["myDream:documentLayout:" + directory],
    assets: {
      folders: (shelf?.roots[directory] ?? []).map(root => localPath(directory, root)).filter(Boolean),
      ratings: relative(shelf?.ratings), labels: relative(shelf?.labels),
      uploads: Object.fromEntries(Object.entries(shelf?.imports ?? {}).filter(([, entry]) => entry.project === directory).map(([file, entry]) => [file, entry.at])),
    },
  });
}

// 项目目录是唯一依据。只恢复相对路径，外部文件夹授权、个人素材及其他项目不随副本导入。
export function restoreProjectData(stores: Stores, directory: string, data: ProjectData) {
  const projects = stores["myDream.projectList"];
  if (projects) {
    const item = projects.projectList.find(p => p.directory === directory) ?? projects.removedProjects?.find(p => p.directory === directory);
    if (item) item.name = data.name;
    if (projects.project?.directory === directory) projects.project.name = data.name;
    (projects.projectDetails ??= {})[directory] = data.details;
    if (data.session) (projects.projectSessions ??= {})[directory] = data.session;
    else if (projects.projectSessions) delete projects.projectSessions[directory];
  }
  const layoutKey = "myDream:documentLayout:" + directory;
  if (data.document) stores[layoutKey] = data.document;
  else delete stores[layoutKey];
  const shelf: Shelf = stores.assetShelf ??= { roots: {}, ratings: {}, labels: {}, tags: [] };
  const { folders, ratings, labels, uploads } = data.assets;
  const separator = directory.includes("\\") ? "\\" : "/";
  const absolute = (folder: string) => folder === "." ? directory : directory + separator + folder.replaceAll("/", separator);
  shelf.roots[directory] = [...(shelf.roots[directory] ?? []).filter(root => !localPath(directory, root)), ...folders.map(absolute)];
  function restore<T>(target: Record<string, T>, values: Record<string, T>) {
    for (const id of Object.keys(target)) if (assetPath(id, directory)) delete target[id];
    for (const [file, value] of Object.entries(values)) {
      target[JSON.stringify([directory, file])] = value;
      for (const folder of folders) if (folder !== "." && file.startsWith(folder + "/")) {
        target[JSON.stringify([absolute(folder), file.slice(folder.length + 1)])] = value;
      }
    }
  }
  restore(shelf.ratings, ratings);
  restore(shelf.labels, labels);
  for (const [file, entry] of Object.entries(shelf.imports ?? {})) if (entry.project === directory) delete shelf.imports![file];
  for (const [file, at] of Object.entries(uploads)) {
    if (!Object.hasOwn(shelf.imports ?? {}, file)) (shelf.imports ??= {})[file] = { project: directory, at };
  }
}

// 仅在项目提交成功后精简全局配置。保留最近项目索引、外部连接、全局库和未迁移项目的旧值。
export function deviceStores(source: Stores, managed: ReadonlySet<string>) {
  const stores: Stores = JSON.parse(JSON.stringify(source));
  const projects = stores["myDream.projectList"];
  const shelf = stores.assetShelf;
  for (const directory of managed) {
    if (projects?.projectDetails) delete projects.projectDetails[directory];
    if (projects?.projectSessions) delete projects.projectSessions[directory];
    delete stores["myDream:documentLayout:" + directory];
    if (!shelf) continue;
    if (shelf.roots[directory]) shelf.roots[directory] = shelf.roots[directory].filter(root => !localPath(directory, root));
    for (const field of [shelf.ratings, shelf.labels]) {
      for (const id of Object.keys(field)) if (assetPath(id, directory)) delete field[id];
    }
  }
  return stores;
}

// 2.0.5 及以前的画布沿用旧标记。只读识别，普通 JSON 不参与迁移。
export function hasCanvasMarker<T>(value: T): value is NonNullable<T> {
  if (!value || typeof value !== "object") return false;
  const document = value as Record<string, unknown>;
  return document.myDreamCanvas === true || (document.myDreamCanvas === undefined && document.toonflowCanvas === true);
}

import { hasCanvasMarker } from "@/lib/projectData";
import { readFile, readdir, stat } from "@mydream/file";
import { isAbsolute, resolve } from "node:path";
import { nodeReferenceSchema, type NodeReference } from "@mydream/tool-canvas/runtime";
import { lockWorkspaceFiles, resolveWorkspacePath, writeWorkspaceFile } from "./files";

type CanvasNode = { id: string; type?: string; parentNode?: string; label?: unknown; data?: { label?: unknown } };
type CanvasDocument = { myDreamCanvas: true; canvasUid?: string; nodes: CanvasNode[]; edges: unknown[]; [key: string]: unknown };
function invalid(message: string, status = 400): never { throw Object.assign(new Error(message), { status }); }
function sameDirectory(left: string, right: string) {
  if (!isAbsolute(left)) return false;
  const normalize = (path: string) => process.platform === "win32" ? resolve(path).toLowerCase() : resolve(path);
  return normalize(left) === normalize(right);
}
async function readCanvas(directory: string, path: string) {
  const file = await resolveWorkspacePath(directory, path);
  const info = await stat(file.path);
  if (!info.isFile() || info.size > 32 * 1024 * 1024) invalid("引用目标须为不超过 32 MB 的画布文件");
  const document = JSON.parse((await readFile(file.path, "utf8")).trimStart()) as CanvasDocument;
  if (!hasCanvasMarker(document) || !Array.isArray(document.nodes) || !Array.isArray(document.edges)) invalid("引用目标不是有效画布");
  return document;
}
function nodeSummary(node: CanvasNode) {
  const label = node.data?.label ?? node.label;
  return { id: node.id, type: node.type ?? "", name: typeof label === "string" ? label.slice(0, 255) : node.id, ...(node.parentNode ? { parentNode: node.parentNode } : {}) };
}
function targetNode(document: CanvasDocument, id: string) {
  const ids = new Set<string>();
  for (const node of document.nodes) {
    if (!node || typeof node.id !== "string" || !node.id || ids.has(node.id)) invalid("画布内存在无效或重复节点 ID，不能准确定位", 409);
    ids.add(node.id);
  }
  const node = document.nodes.find(node => node.id === id);
  if (!node) invalid("引用节点已删除或不存在", 404);
  return node;
}
async function findCanvas(directory: string, uid: string) {
  const folders = [""];
  const matches: { canvasPath: string; document: CanvasDocument }[] = [];
  let scanned = 0, bytes = 0;
  // ACT: 按需扫描文件身份以检测外部复制导致的冲突；单次最多 10000 项/128 MB，不持久化易过期索引。
  for (const folder of folders) {
    const location = folder ? (await resolveWorkspacePath(directory, folder)).path : directory;
    for (const entry of await readdir(location, { withFileTypes: true })) {
      if (++scanned > 10000) invalid("项目文件过多，无法完整校验引用身份", 413);
      const path = folder ? `${folder}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (!["assets", ".agent", ".git", "node_modules", ".trash"].includes(entry.name.toLowerCase())) folders.push(path);
        continue;
      }
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".json")) continue;
      const file = await resolveWorkspacePath(directory, path);
      const info = await stat(file.path);
      bytes += info.size;
      if (info.size > 32 * 1024 * 1024 || bytes > 128 * 1024 * 1024) invalid("项目画布过大，无法完整校验引用身份", 413);
      let document: CanvasDocument;
      try { document = JSON.parse((await readFile(file.path, "utf8")).trimStart()); }
      catch (error) { if (error instanceof SyntaxError) continue; throw error; }
      if (hasCanvasMarker(document) && document.canvasUid === uid) matches.push({ canvasPath: path, document });
      if (matches.length > 1) invalid("项目中存在重复画布 ID，引用有歧义，请先处理重复画布", 409);
    }
  }
  if (!matches.length) invalid("引用画布已删除或不存在", 404);
  return matches[0]!;
}
export async function createNodeReference(directory: string, canvasPath: string, nodeId: string): Promise<NodeReference> {
  const file = await resolveWorkspacePath(directory, canvasPath);
  const release = lockWorkspaceFiles([file.path]);
  let document: CanvasDocument;
  try {
    document = await readCanvas(directory, canvasPath);
    targetNode(document, nodeId);
    if (!document.canvasUid) {
      await writeWorkspaceFile(file.path, JSON.stringify(document));
      document = await readCanvas(directory, canvasPath);
    }
  } finally { release(); }
  const node = targetNode(document, nodeId);
  const reference = nodeReferenceSchema.parse({ type: "myDream.nodeRef", version: 1, directory, canvasId: document.canvasUid, canvasPath, nodeId, name: nodeSummary(node).name, kind: node.type === "canvasGroup" ? "group" : "node" });
  await resolveNodeReference(directory, reference);
  return reference;
}
export async function resolveNodeReference(directory: string, input: NodeReference | string) {
  let value: unknown = input;
  if (typeof value === "string") {
    try { value = JSON.parse(value); } catch { invalid("请提供完整的复制引用 JSON"); }
  }
  const reference = nodeReferenceSchema.parse(value);
  if (!sameDirectory(reference.directory, directory)) invalid("引用属于其他项目，请先打开引用指定的项目", 409);
  const { canvasPath, document } = await findCanvas(directory, reference.canvasId);
  const node = targetNode(document, reference.nodeId);
  const kind = node.type === "canvasGroup" ? "group" : "node";
  if (kind !== reference.kind) invalid("引用对象类型已变化，请重新复制引用", 409);
  const members = kind === "group" ? document.nodes.filter(item => item.parentNode === node.id) : [];
  return { reference: { ...reference, directory, canvasPath, name: nodeSummary(node).name }, canvasId: canvasPath, stableCanvasId: reference.canvasId,
    nodeIds: [node.id], node: nodeSummary(node), ...(kind === "group" ? { members: members.slice(0, 50).map(nodeSummary), memberCount: members.length, truncated: members.length > 50 } : {}) };
}

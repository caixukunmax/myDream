import { join } from "node:path";
import { lstatSync, mkdirSync, readFileSync, writeAtomicSync } from "@toonflow/file";
import { appProduct } from "@/lib/product";
import conf from "@/utils/conf";

export function localProject() {
  return appProduct.localOnly && !conf.get("settings", {}).multiTenantEnabled;
}

function inspect(path: string) {
  try { return lstatSync(path); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
}

// 只允许服务端指定的文件名。项目可能来自外部，拒绝跟随链接或覆盖未知格式。
export function projectFolder(directory: string, create = false) {
  const folder = join(directory, ".myDream");
  if (create && !inspect(folder)) {
    try { mkdirSync(folder, { mode: 0o700 }); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
  }
  const info = inspect(folder);
  if (info && (!info.isDirectory() || info.isSymbolicLink())) throw new Error("项目的 .myDream 必须是普通目录");
  return folder;
}

type FileName = "project.json" | "bindings.json";
const limit = 8 * 1024 * 1024;

export function readProjectFile(directory: string, name: FileName): unknown {
  const path = join(projectFolder(directory), name);
  const info = inspect(path);
  if (!info) return undefined;
  if (!info.isFile() || info.isSymbolicLink() || info.size > limit) throw new Error("项目文件无效：" + name);
  try { return JSON.parse(readFileSync(path, "utf8")); }
  catch { throw new Error("无法读取项目文件，原件已保留：" + name); }
}

export function writeProjectFile(directory: string, name: FileName, value: unknown, exclusive = false) {
  const path = join(projectFolder(directory, true), name);
  const info = inspect(path);
  if (info && (!info.isFile() || info.isSymbolicLink())) throw new Error("项目文件无效：" + name);
  const text = JSON.stringify(value, null, 2);
  if (Buffer.byteLength(text) > limit) throw new Error("项目元数据超过 8 MB");
  writeAtomicSync(path, text, { exclusive, mode: 0o600 });
}

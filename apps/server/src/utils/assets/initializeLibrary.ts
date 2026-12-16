import { lstat, mkdir, readFile, writeAtomic } from "@mydream/file";
import { resolve } from "node:path";

// 首次补齐随包提供的通用样音；已有目录中的文件不覆盖，目录不完整时可继续补齐。
export default async function initializeLibrary(source: string, assets: string, lazy = false) {
  async function directory(path: string) {
    await mkdir(path, { recursive: true });
    const info = await lstat(path);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error("声音库目录必须是普通目录");
  }
  await directory(assets);
  const target = resolve(assets, "voiceLibrary");
  await directory(target);
  const catalogPath = resolve(target, "catalog.json");
  const existing = await lstat(catalogPath).catch((cause: NodeJS.ErrnoException) => { if (cause.code === "ENOENT") return null; throw cause; });
  if (existing) {
    if (!existing.isFile() || existing.isSymbolicLink()) throw new Error("声音库目录文件无效");
    return;
  }
  const catalog = await readFile(resolve(source, "catalog.json"));
  const value = JSON.parse(catalog.toString("utf8"));
  if (value.schemaVersion !== 1 || !Array.isArray(value.voices) || value.total !== value.voices.length || value.voices.length > 10000
    || value.voices.some((voice: { file?: unknown }) => typeof voice.file !== "string" || !/^media\/voice[a-f0-9]{64}\.(wav|mp3|m4a|flac)$/.test(voice.file))) throw new Error("内置声音库目录无效");
  await directory(resolve(target, "media"));
  const samples = lazy ? [] : value.voices.map((voice: { file: string }) => voice.file);
  for (const name of [...new Set<string>(samples), "sourceNotice.md"]) {
    const from = resolve(source, name), to = resolve(target, name);
    const info = await lstat(from);
    if (!info.isFile() || info.isSymbolicLink()) throw new Error("内置声音素材必须是普通文件");
    try { await writeAtomic(to, await readFile(from), { exclusive: true }); }
    catch (cause) { if ((cause as NodeJS.ErrnoException).code !== "EEXIST") throw cause; }
  }
  // catalog 最后独占发布，拷贝中断不留下声称已完成的目录。
  try { await writeAtomic(catalogPath, catalog, { exclusive: true }); }
  catch (cause) { if ((cause as NodeJS.ErrnoException).code !== "EEXIST") throw cause; }
}

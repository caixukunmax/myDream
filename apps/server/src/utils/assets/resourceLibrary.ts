import { createHash } from "node:crypto";
import { extname, resolve } from "node:path";
import { lstat, mkdir, open, readFile, unlink, writeAtomic } from "@mydream/file";
import type { ResourceDownload, ResourceEntry, ResourceGroup, ResourceManifest, ResourceStatus } from "@/types/resources";
import type { Request } from "express";

function hash(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex");
}

function failure(message: string, status = 400) {
  return Object.assign(new Error(message), { status });
}

async function info(path: string) {
  const stat = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (stat && (!stat.isFile() || stat.isSymbolicLink())) throw failure("资源路径无效");
  return stat;
}

export function resourceLibrary(req: Request): Awaited<ReturnType<typeof createResourceLibrary>> | undefined {
  return req.app.locals.resources;
}

export async function createResourceLibrary(root: string, data: string, download?: ResourceDownload) {
  const index = resolve(root, "resources.json");
  if (!await info(index)) return;
  const manifest: ResourceManifest = JSON.parse(await readFile(index, "utf8"));
  const { name, size, entries } = manifest;
  if (!/^myDreamResources[a-f0-9]{20}\.pack$/.test(name)) throw failure("资源包名称无效");
  const paths = new Map<string, number>();
  let offset = 0;
  for (const [i, item] of entries.entries()) {
    if (!/^(directorStyles\/images|handbooks|promptLibrary\/media|voiceLibrary\/media)\/[\w-]+\.(png|mp4|wav|mp3|m4a|flac|pdf|html)$/.test(item.path)
      || paths.has(item.path) || ![item.digest, item.hash].every(v => /^[0-9a-f]{64}$/.test(v))
      || item.offset !== offset || !Number.isSafeInteger(item.length) || item.length < 1 || item.length > 48 * 1024 * 1024
      || !Number.isSafeInteger(item.size) || item.size < 1 || item.size > 64 * 1024 * 1024) throw failure("资源清单无效");
    offset += item.length;
    paths.set(item.path, i);
  }
  if (offset !== size || !entries.length) throw failure("资源清单大小无效");
  const cache = resolve(data, "resourceCache");
  const pack = resolve(data, "..", name);
  const preference = resolve(cache, "preferences.json");
  async function ensureCache() {
    await mkdir(cache, { recursive: true });
    const stat = await lstat(cache);
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw failure("资源缓存目录无效");
  }
  await ensureCache();
  let automatic = !(await info(preference)) || JSON.parse(await readFile(preference, "utf8")).automatic !== false;
  const inFlight = new Map<number, Promise<string>>();
  const cachedPath = (item: ResourceEntry) => resolve(cache, item.hash + extname(item.path));

  async function existing(item: ResourceEntry) {
    if (item.group !== "voices") return;
    // 旧版样音属于用户资产目录，保留原文件，绝不随缓存清理。
    for (const part of ["assets", "assets/voiceLibrary", "assets/voiceLibrary/media"]) {
      const stat = await lstat(resolve(data, part)).catch((e: NodeJS.ErrnoException) => {
        if (e.code !== "ENOENT") throw e;
      });
      if (!stat?.isDirectory() || stat.isSymbolicLink()) return;
    }
    const path = resolve(data, "assets", item.path);
    if ((await info(path))?.size === item.size) return path;
  }

  async function local(item: ResourceEntry, verify: boolean) {
    const path = cachedPath(item);
    if ((await info(path))?.size === item.size && (!verify || hash(await readFile(path)) === item.hash)) return { state: "cached", path } as const;
    const previous = await existing(item);
    if (previous && hash(await readFile(previous)) === item.hash) return { state: "existing", path: previous } as const;
  }

  async function status(): Promise<ResourceStatus> {
    await ensureCache();
    const list: ResourceStatus["entries"] = [];
    for (const item of entries) {
      const { group, offset, length, size } = item;
      list.push({ group, offset, length, size, state: (await local(item, false))?.state ?? "missing" });
    }
    return { name, size, automatic, offline: (await info(pack))?.size === size, entries: list };
  }

  async function readRange(start: number, length: number, signal: AbortSignal) {
    signal.throwIfAborted();
    if ((await info(pack))?.size === size) {
      const handle = await open(pack, "r");
      try {
        const data = Buffer.alloc(length);
        let received = 0;
        while (received < length) {
          const { bytesRead } = await handle.read(data, received, length - received, start + received);
          if (!bytesRead) throw failure("离线包不完整，请重新导入");
          received += bytesRead;
        }
        return data;
      } finally { await handle.close(); }
    }
    if (!download) throw failure("请在设置的资源管理中导入离线包", 503);
    return download(name, start, length, signal);
  }

  async function prepare(first: number, last: number, signal: AbortSignal, supplied?: Uint8Array, implicit = false) {
    const a = entries[first], b = entries[last];
    if (!a || !b || last < first || a.group !== b.group) throw failure("资源范围无效");
    const length = b.offset + b.length - a.offset;
    if (length > 48 * 1024 * 1024 || supplied && supplied.length !== length) throw failure("资源包长度错误");
    await ensureCache();
    const missing = [];
    for (let i = first; i <= last; i++) {
      const item = entries[i]!;
      const found = await local(item, true);
      if (!found) missing.push(item);
      else if (first === last) return found.path;
    }
    if (!missing.length) return cachedPath(a);
    if (implicit && !automatic && (await info(pack))?.size !== size) throw failure("已关闭按需下载，请在设置的资源管理中下载或导入离线包", 409);
    const bytes = supplied ?? await readRange(a.offset, length, signal);
    if (bytes.length !== length) throw failure("资源包不完整，请重试");
    for (const item of missing) {
      signal.throwIfAborted();
      const start = item.offset - a.offset;
      const frame = bytes.subarray(start, start + item.length);
      // 先校验内置清单中的压缩帧哈希，再解压，外部文件不能提供目录、路径或解压参数。
      if (hash(frame) !== item.digest) throw failure("离线包版本不匹配或资源已损坏，请重新下载");
      const unpacked = Bun.zstdDecompressSync(frame);
      if (unpacked.length !== item.size || hash(unpacked) !== item.hash) throw failure("资源校验失败");
      await ensureCache();
      await writeAtomic(cachedPath(item), unpacked);
    }
    return cachedPath(a);
  }

  async function resolveFile(path: string) {
    const index = paths.get(path);
    if (index === undefined) return;
    const running = inFlight.get(index);
    if (running) return running;
    const task = prepare(index, index, AbortSignal.timeout(180000), undefined, true).finally(() => inFlight.delete(index));
    inFlight.set(index, task);
    return task;
  }

  async function clear(group?: ResourceGroup) {
    await ensureCache();
    if (inFlight.size) throw failure("资源正在读取，请稍后再清理", 409);
    for (const entry of entries) {
      if (group && entry.group !== group) continue;
      const path = cachedPath(entry);
      if (await info(path)) await unlink(path);
    }
  }

  async function setAutomatic(value: boolean) {
    await ensureCache();
    await writeAtomic(preference, JSON.stringify({ automatic: value }));
    automatic = value;
  }
  return { status, prepare, resolveFile, clear, setAutomatic, name };
}

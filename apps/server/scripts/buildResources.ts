import { createHash, randomUUID } from "node:crypto";
import { basename, resolve } from "node:path";
import { appendFile, cp, mkdir, readFile, readdir, rename, rm, writeAtomic } from "@mydream/file";
import { PhotonImage, resize, SamplingFilter } from "@silvia-odwyer/photon-node";
import type { ResourceEntry, ResourceGroup, ResourceManifest } from "../src/types/resources";

const root = resolve(import.meta.dir, "../../..");
const web = resolve(root, "build/web");
const voices = resolve(root, "resources/voiceLibrary");
const target = resolve(root, "build/desktop/lean");
const packs = resolve(root, "build/desktop/resourcePacks");
const temp = resolve(packs, randomUUID());
const entries: ResourceEntry[] = [];
const packHash = createHash("sha256");
let offset = 0;

function hash(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex");
}

// 每个文件单独压缩，可从同一个离线包按字节范围读取。索引只随应用分发。
async function collect(group: ResourceGroup, directory: string, prefix: string, pattern: RegExp) {
  const names = (await readdir(directory)).filter(name => pattern.test(name)).sort();
  if (!names.length) throw new Error("资源目录为空：" + directory);
  for (const name of names) {
    const data = await readFile(resolve(directory, name));
    const digest = hash(data);
    if (group === "voices" && !name.startsWith("voice" + digest + ".")) throw new Error("样音校验失败：" + name);
    const frame = Bun.zstdCompressSync(data);
    if (!data.length || frame.length > 48 * 1024 * 1024 || data.length > 64 * 1024 * 1024) throw new Error("资源大小超出限制：" + name);
    entries.push({ path: prefix + name, group, offset, length: frame.length, digest: hash(frame), size: data.length, hash: digest });
    await appendFile(temp, frame);
    packHash.update(frame);
    offset += frame.length;
    if (group === "directors") {
      const image = PhotonImage.new_from_byteslice(data);
      try {
        const width = Math.min(540, image.get_width());
        const thumb = resize(image, width, Math.max(1, Math.round(image.get_height() * width / image.get_width())), SamplingFilter.Triangle);
        try { await writeAtomic(resolve(target, "web/directorStyles/thumbs", basename(name, ".png") + ".jpg"), thumb.get_bytes_jpeg(80)); }
        finally { thumb.free(); }
      } finally { image.free(); }
    }
  }
}

await mkdir(packs, { recursive: true });
await rm(target, { recursive: true, force: true });
await mkdir(resolve(target, "web/directorStyles/thumbs"), { recursive: true });
await mkdir(resolve(target, "libraries/voiceLibrary"), { recursive: true });
try {
  await collect("directors", resolve(web, "directorStyles/images"), "directorStyles/images/", /\.png$/i);
  await collect("voices", resolve(voices, "media"), "voiceLibrary/media/", /\.(wav|mp3|m4a|flac)$/i);
  await collect("handbook", resolve(web, "handbooks"), "handbooks/", /^lightingHandbook\.(pdf|html)$/);
  await collect("videos", resolve(web, "promptLibrary/media"), "promptLibrary/media/", /\.mp4$/i);
  const files = new Set(entries.map(item => resolve(web, item.path)));
  await cp(web, resolve(target, "web"), { recursive: true, filter: source => !files.has(resolve(source)) });
  const index = resolve(target, "web/index.html");
  await writeAtomic(index, (await readFile(index, "utf8")).replace("<html ", "<html data-local-resources "));
  for (const name of ["catalog.json", "sourceNotice.md"]) {
    const data = await readFile(resolve(voices, name));
    if (name === "catalog.json" && JSON.parse(data.toString()).voices.some((v: { file: string }) => !files.has(resolve(web, "voiceLibrary", v.file))))
      throw new Error("声音库清单与离线包不一致");
    await writeAtomic(resolve(target, "libraries/voiceLibrary", name), data);
  }
  const name = "myDreamResources" + packHash.digest("hex").slice(0, 20) + ".pack";
  const manifest: ResourceManifest = { name, size: offset, entries };
  await rename(temp, resolve(packs, name));
  await writeAtomic(resolve(target, "libraries/resources.json"), JSON.stringify(manifest));
  console.log("myDream 离线资源包", name, entries.length, offset);
} finally { await rm(temp, { force: true }); }

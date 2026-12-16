import { hasCanvasMarker } from "@/lib/projectData";
import { constants, copyFile, createReadStream, lstat, mkdir, readFile, readdir, unlink, writeAtomic } from "@mydream/file";
import { createHash } from "node:crypto";
import { extname } from "node:path";
import { z } from "zod";
import { projectTagsSchema } from "@mydream/tool-canvas/runtime";
import { mentionNodeName, mentionNodeOutputs, mentionOutputValue, mentionRecord, type MentionCanvasNode } from "@/agent/mentionSources";
import { lockWorkspaceFiles, resolveWorkspacePath } from "./files";

const manifestSchema = z.strictObject({ version: z.literal(1), files: z.array(z.strictObject({
  path: z.string().regex(/^[^/\\]+\/[^/\\]+ · [a-f0-9]{16}(?:\.[^/\\]+)?$/), hash: z.string().regex(/^[a-f0-9]{64}$/),
  canvasPath: z.string(), nodeId: z.string(), outputId: z.string(), name: z.string(),
})) });
function fileName(value: string) {
  return value.normalize("NFC").replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").replace(/[. ]+$/g, "").slice(0, 70) || "未命名";
}
async function digest(path: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

async function readCatalog(directory: string, path: string, legacy: string) {
  try { return await readFile(path, "utf8"); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return readFile((await resolveWorkspacePath(directory, legacy)).path, "utf8");
  }
}

// ACT: 打开时汇总磁盘中所有画布的当前输出；仅管理清单中校验值未变的副本，原素材及手动放入的文件不动。
export async function syncFinalAssets(directory: string) {
  const target = await resolveWorkspacePath(directory, "定稿");
  const release = lockWorkspaceFiles([target.path]);
  try {
    await mkdir(target.path, { recursive: true });
    const manifestPath = (await resolveWorkspacePath(directory, "定稿/.myDreamFinalAssets.json")).path;
    let previous: z.infer<typeof manifestSchema> = { version: 1, files: [] };
    try { previous = manifestSchema.parse(JSON.parse(await readCatalog(directory, manifestPath, "定稿/.toonflowFinalAssets.json"))); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
    let approved = new Set(["approved"]);
    try {
      const catalog = (await resolveWorkspacePath(directory, ".myDreamTags.json")).path;
      const tags = projectTagsSchema.parse(JSON.parse(await readCatalog(directory, catalog, ".toonflowTags.json"))).tags;
      approved = new Set(tags.filter(tag => tag.id === "approved" || tag.name === "已定稿").map(tag => tag.id));
    } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
    const files: z.infer<typeof manifestSchema>["files"] = [];
    const warnings: string[] = [];
    const folders = [""];
    let scanned = 0, bytes = 0;
    for (const folder of folders) {
      const location = (await resolveWorkspacePath(directory, folder)).path;
      for (const entry of await readdir(location, { withFileTypes: true })) {
        if (++scanned > 10000) throw new Error("项目文件过多，无法完整汇总定稿资产");
        const canvasPath = folder ? `${folder}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          if (!["assets", ".agent", ".git", "node_modules", ".trash", "定稿"].includes(entry.name.toLowerCase())) folders.push(canvasPath);
          continue;
        }
        if (!entry.isFile() || !/\.json$/i.test(entry.name)) continue;
        const source = (await resolveWorkspacePath(directory, canvasPath)).path;
        const info = await lstat(source);
        bytes += info.size;
        if (info.size > 32 * 1024 * 1024 || bytes > 128 * 1024 * 1024) throw new Error("项目画布过大，无法完整汇总定稿资产");
        let canvas: { myDreamCanvas?: boolean; nodes?: MentionCanvasNode[] };
        try { canvas = JSON.parse((await readFile(source, "utf8")).trimStart()); }
        catch (error) { if (error instanceof SyntaxError) continue; throw error; }
        if (!canvas || !hasCanvasMarker(canvas) || !Array.isArray(canvas.nodes)) continue;
        for (const node of canvas.nodes) {
          if (!node || typeof node.id !== "string" || !mentionRecord(node.data)
            || !Array.isArray(node.data.tagIds) || !node.data.tagIds.some(id => typeof id === "string" && approved.has(id))) continue;
          const name = mentionNodeName(node);
          const outputs = mentionNodeOutputs(node).filter(output => output.available);
          if (!outputs.length && node.type !== "canvasGroup") warnings.push(`${name}：已定稿但暂无可导出的输出`);
          for (const output of outputs) {
            const value = mentionOutputValue(node, output.id);
            if (!value) continue;
            let sourcePath: string | undefined, text: string | undefined;
            if (value.textPath) sourcePath = value.textPath;
            else if (mentionRecord(value.value)) sourcePath = String(value.value.url);
            else text = String(value.value);
            if (sourcePath && /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(sourcePath)) {
              warnings.push(`${name}：输出不是项目内文件，未复制`);
              continue;
            }
            const sourceFile = sourcePath ? (await resolveWorkspacePath(directory, sourcePath)).path : undefined;
            if (sourceFile && !(await lstat(sourceFile)).isFile()) throw new Error(`${name}：定稿输出不是普通文件`);
            const hash = sourceFile ? await digest(sourceFile) : createHash("sha256").update(text ?? "").digest("hex");
            const identity = createHash("sha256").update(JSON.stringify([canvasPath, node.id, output.id, hash])).digest("hex").slice(0, 16);
            const extension = sourcePath ? extname(sourcePath).slice(0, 16) : ".txt";
            const canvasFolder = `画布_${fileName(canvasPath.replace(/\.json$/i, ""))}_${createHash("sha256").update(canvasPath).digest("hex").slice(0, 8)}`;
            const exportFolder = (await resolveWorkspacePath(directory, `定稿/${canvasFolder}`)).path;
            await mkdir(exportFolder, { recursive: true });
            const path = `${canvasFolder}/${fileName(name)}${outputs.length > 1 ? ` · ${fileName(output.name)}` : ""} · ${identity}${extension}`;
            const destination = (await resolveWorkspacePath(directory, `定稿/${path}`)).path;
            try {
              if (sourceFile) await copyFile(sourceFile, destination, constants.COPYFILE_EXCL);
              else await writeAtomic(destination, text ?? "", { exclusive: true });
            } catch (error) {
              if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
              if (await digest(destination) !== hash) throw new Error(`定稿副本被手动修改，请先移走后重试：${path}`);
            }
            if (await digest(destination) !== hash) throw new Error(`${name}：原素材在复制期间变化，请重新打开定稿目录`);
            files.push({ path, hash, canvasPath, nodeId: node.id, outputId: output.id, name });
          }
        }
      }
    }
    const current = new Set(files.map(file => file.path));
    for (const old of previous.files) {
      if (current.has(old.path)) continue;
      try {
        const path = (await resolveWorkspacePath(directory, `定稿/${old.path}`)).path;
        if (await digest(path) === old.hash) await unlink(path);
        else warnings.push(`保留手动修改的旧副本：${old.path}`);
      } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
    }
    await writeAtomic(manifestPath, `${JSON.stringify({ version: 1, files }, null, 2)}\n`);
    return { path: "定稿", count: files.length, warnings };
  } finally { release(); }
}

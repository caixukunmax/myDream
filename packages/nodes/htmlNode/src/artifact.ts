import { z } from "@toonflow/nodes-scaffold/runtime";
import { marked } from "marked";

export function workspacePath(value: string) {
  const path = value.replaceAll("\\", "/");
  if (!path || /^(?:[a-z][a-z\d+.-]*:|\/)/i.test(path) || /[\0?#]/.test(path) || path.split("/").some(part => !part || part === "." || part === "..")) throw new Error("素材路径必须位于当前工作区内");
  return path;
}

export const referenceSchema = z.strictObject({
  id: z.string().min(1).max(100), label: z.string().max(300), purpose: z.string().max(300),
  path: z.string().min(1).max(2000).refine(value => { try { workspacePath(value); return true; } catch { return false; } }, "无效的工作区素材路径"),
  mimeType: z.enum(["image/png", "image/jpeg", "image/webp", "image/gif", "image/svg+xml", "image/avif", "image/bmp"]),
  sourceNodeId: z.string().max(100).optional(), sourceHandle: z.string().max(100).optional(),
});
export const shotSchema = z.strictObject({
  id: z.string().min(1).max(100), number: z.string().min(1).max(50), title: z.string().max(300), duration: z.number().min(0).max(86400),
  camera: z.string().max(20000), action: z.string().max(50000), dialogue: z.string().max(50000), sound: z.string().max(20000), notes: z.string().max(50000),
  prompt: z.string().max(200000).optional(),
  references: z.array(referenceSchema).max(100), primaryRefId: z.string().max(100).nullable(),
}).superRefine((shot, context) => {
  if (new Set(shot.references.map(item => item.id)).size !== shot.references.length) context.addIssue({ code: "custom", message: "参考图ID重复" });
  if (shot.primaryRefId && !shot.references.some(item => item.id === shot.primaryRefId)) context.addIssue({ code: "custom", message: "主图不在本镜参考图列表内" });
});
export const artifactSchema = z.strictObject({
  version: z.literal(1), mode: z.enum(["html", "storyboard"]), title: z.string().max(500), html: z.string().max(2_000_000),
  templateVersion: z.literal(1), shots: z.array(shotSchema).max(1000), media: z.array(referenceSchema).max(1000), notes: z.string().max(1_000_000),
  pageState: z.json(), source: z.strictObject({ nodeId: z.string(), path: z.string() }).optional(),
}).superRefine((artifact, context) => {
  if (new Set(artifact.shots.map(shot => shot.id)).size !== artifact.shots.length) context.addIssue({ code: "custom", message: "镜头ID重复" });
  if (new Set(artifact.media.map(item => item.id)).size !== artifact.media.length) context.addIssue({ code: "custom", message: "素材ID重复" });
  if (JSON.stringify(artifact.pageState).length > 1_000_000) context.addIssue({ code: "custom", message: "页面状态超过1MB" });
});
export type Artifact = z.infer<typeof artifactSchema>;
export type Shot = z.infer<typeof shotSchema>;
export type MediaReference = z.infer<typeof referenceSchema>;
export type PromptMedia = { id: string; label: string; path: string; mimeType: string; kind: "image" | "video" | "audio" };
export type PromptMaterialOption = PromptMedia & { unavailable: string };
export type NavigationItem = { id: string; label: string; detail?: string; reference?: MediaReference };

export function blankArtifact(title = "HTML页面", mode: Artifact["mode"] = "html"): Artifact {
  return { version: 1, mode, title, html: "", templateVersion: 1, shots: [], media: [], notes: "", pageState: {} };
}
export function blankShot(number: string): Shot {
  return { id: crypto.randomUUID(), number, title: "", duration: 0, camera: "", action: "", dialogue: "", sound: "", notes: "", prompt: "", references: [], primaryRefId: null };
}
export function shotPrompt(shot: Pick<Shot, "prompt" | "camera" | "action" | "dialogue" | "sound" | "notes">) {
  if (shot.prompt !== undefined) return shot.prompt;
  return [
    shot.camera ? `镜头：${shot.camera}` : "",
    shot.action ? `画面与动作：${shot.action}` : "",
    `对白：\n${shot.dialogue || "无台词"}`,
    shot.sound ? `声音：${shot.sound}` : "",
    shot.notes ? `剪辑与表演：\n${shot.notes}` : "",
  ].filter(Boolean).join("\n\n");
}
export function imageMime(path: string): MediaReference["mimeType"] {
  const types: Record<string, MediaReference["mimeType"]> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", svg: "image/svg+xml", avif: "image/avif", bmp: "image/bmp" };
  const mime = types[path.split(".").at(-1)?.toLowerCase() || ""];
  if (!mime) throw new Error("请选择PNG、JPEG、WebP、GIF、SVG、AVIF或BMP图片");
  return mime;
}
export function resolveImagePath(source: string, documentPath: string) {
  if (/^(?:[a-z][a-z\d+.-]*:|\/)/i.test(source)) throw new Error("导入分镜图片须为工作区相对路径");
  const parts = workspacePath(documentPath).split("/").slice(0, -1);
  for (const part of decodeURIComponent(source).replaceAll("\\", "/").split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") { if (!parts.length) throw new Error("图片超出工作区"); parts.pop(); }
    else parts.push(part);
  }
  return workspacePath(parts.join("/"));
}
export function splitStoryboardAudio(value: string) {
  const speech = [...value.matchAll(/[A-Za-z\u4e00-\u9fff]{1,12}[：:][“「][^”」]*[”」]/g)].map(match => match[0]);
  if (speech.length) {
    let sound = value;
    for (const line of speech) sound = sound.replace(line, "");
    return { dialogue: speech.join("\n"), sound: sound.trim() };
  }
  if (/^无(?:对白|台词)/.test(value)) return { dialogue: "", sound: value.replace(/^无(?:对白|台词)[。；，]?\s*/, "") };
  if (/[A-Za-z\u4e00-\u9fff]{1,12}[：:]/.test(value)) return { dialogue: value, sound: "" };
  return { dialogue: "", sound: value };
}
export function importStoryboard(text: string, sourcePath: string, sourceNodeId: string): Artifact {
  const document = new DOMParser().parseFromString(marked.parse(text, { async: false }) as string, "text/html");
  const rows = [...document.querySelectorAll("tr")].filter(row => row.querySelector("h3")?.textContent?.match(/^S\d+\s*[｜|]/));
  if (!rows.length) throw new Error("未找到按S01等镜号组织的图文分镜行");
  const result = blankArtifact(document.querySelector("h1")?.textContent?.trim() || "分镜表", "storyboard");
  result.source = { nodeId: sourceNodeId, path: sourcePath };
  result.shots = rows.map(row => {
    const heading = row.querySelector("h3")!.textContent!.trim();
    const [number, ...title] = heading.split(/[｜|]/);
    const shot = blankShot(number.trim()); shot.title = title.join("｜").trim();
    const paragraphs = [...row.querySelectorAll("td:last-child > p")].map(item => item.textContent?.trim() || "");
    const first = paragraphs.shift() || "";
    shot.duration = Number(first.match(/([\d.]+)秒/)?.[1] || 0);
    shot.camera = first.replace(/^[\d.]+秒\s*[·・]?\s*/, "");
    for (const paragraph of paragraphs) {
      if (paragraph.startsWith("动作：")) shot.action = paragraph.slice(3);
      else if (paragraph.startsWith("对白 / 声音：")) {
        Object.assign(shot, splitStoryboardAudio(paragraph.slice(8)));
      } else shot.notes += `${shot.notes ? "\n" : ""}${paragraph}`;
    }
    const image = row.querySelector("img");
    if (image?.getAttribute("src")) {
      const path = resolveImagePath(image.getAttribute("src")!, sourcePath);
      const reference: MediaReference = { id: crypto.randomUUID(), label: `${shot.number} 当前参考图`, purpose: "构图参考", path, mimeType: imageMime(path) };
      shot.references.push(reference); shot.primaryRefId = reference.id;
    }
    shot.prompt = shotPrompt({ ...shot, prompt: undefined });
    return shot;
  });
  result.notes = text;
  return artifactSchema.parse(result);
}
export function artifactText(artifact: Artifact) {
  if (artifact.mode === "html") return artifact.html;
  return `${artifact.title}\n\n${artifact.shots.map(shot => `${shot.number}｜${shot.title} · ${shot.duration}秒\n${shotPrompt(shot)}`).join("\n\n")}`;
}
export function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
}
export function storyboardHtml(artifact: Artifact) {
  const escape = escapeHtml;
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(artifact.title)}</title><style>body{margin:0;background:#f3f4f6;color:#202631;font:16px/1.7 system-ui}header,main{max-width:1300px;margin:auto;padding:24px}nav{display:flex;gap:12px;flex-wrap:wrap}article{background:white;border-radius:12px;padding:24px;margin:24px 0}img{max-width:100%;height:auto}figure{margin:12px 0}p{white-space:pre-wrap}a{color:#355bd6}</style></head><body><header><h1>${escape(artifact.title)}</h1><nav>${artifact.shots.map(shot => `<a href="#${escape(shot.id)}">${escape(shot.number)}</a>`).join("")}</nav></header><main>${artifact.shots.map(shot => `<article id="${escape(shot.id)}"><h2>${escape(shot.number)}｜${escape(shot.title)} · ${shot.duration}秒</h2>${shot.references.map(reference => `<figure><img data-media-id="${escape(reference.id)}" alt="${escape(reference.label)}"><figcaption>${escape(reference.label)} · ${escape(reference.purpose)}${reference.id === shot.primaryRefId ? " · 主图" : ""}</figcaption></figure>`).join("")}<p>${escape(shotPrompt(shot))}</p></article>`).join("")}</main></body></html>`;
}

import { presets, type Entry } from "./catalog";

const base = import.meta.env.BASE_URL;
const sheetZoom = 1.024;
type Sheet = {
  url: string; columns: number; rows: number; column: number; row: number;
  style: { backgroundImage: string; backgroundSize: string; backgroundPosition: string; transform: string };
};
const sheets = new Map<string, Sheet>();
const clips = new Map<string, string>();

// 按目录的原始顺序建立索引，搜索、收藏、翻页和重命名不会改变预览。
function registerSheet(source: string, name: string, columns: number, rows: number, offset = 0) {
  const entries = presets.filter(item => item.source === source).slice(offset, offset + columns * rows);
  const url = base + "guidance/" + name + ".png";
  entries.forEach((entry, i) => {
    const column = i % columns, row = Math.floor(i / columns);
    sheets.set(entry.id, {
      url, columns, rows, column, row,
      style: {
        backgroundImage: "url(" + url + ")",
        backgroundSize: columns * 100 + "% " + rows * 100 + "%",
        backgroundPosition: column * 100 / (columns - 1) + "% " + row * 100 / (rows - 1) + "%",
        transform: "scale(" + sheetZoom + ")",
      },
    });
  });
}

registerSheet("影视风格", "stylePeriod", 2, 4);
registerSheet("影视风格", "styleGenre", 2, 3, 8);
registerSheet("官方配色", "colorNight", 3, 3);
registerSheet("官方配色", "colorDay", 3, 3, 9);
registerSheet("官方构图", "composeA", 2, 3);
registerSheet("官方构图", "composeB", 2, 3, 6);
// 风格视频与同一条目的静态参考图共存，导入的本地素材仍有优先权。
clips.set("影视风格/古偶仙侠风", base + "guidance/styleXianxia.mp4");
clips.set("影视风格/武侠江湖风", base + "guidance/styleWuxia.mp4");
clips.set("影视风格/新中式美学风", base + "guidance/styleNewChinese.mp4");
clips.set("影视风格/民国谍战风", base + "guidance/styleRepublicSpy.mp4");
presets.filter(item => item.source === "官方节奏").forEach((entry, index) => {
  clips.set(entry.id, base + "guidance/rhythm" + String(index + 1).padStart(2, "0") + ".mp4");
});

export function previewSheet(entry: Entry) {
  return entry.files?.[0] ? undefined : sheets.get(entry.id);
}

// 只提取当前格的可见区域。与预览共用缩放比例，避开拼图接缝和相邻画面。
export async function previewImageBlob(sheet: Sheet | undefined, src: string) {
  const response = await fetch(sheet?.url || src);
  if (!response.ok) throw new Error("预览图片读取失败");
  const blob = await response.blob();
  if (!sheet) return blob;
  const bitmap = await createImageBitmap(blob);
  try {
    const cellWidth = bitmap.width / sheet.columns, cellHeight = bitmap.height / sheet.rows;
    const width = Math.round(cellWidth / sheetZoom), height = Math.round(cellHeight / sheetZoom);
    const left = Math.round((sheet.column + .5) * cellWidth - width / 2);
    const top = Math.round((sheet.row + .5) * cellHeight - height / 2);
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("无法提取预览图");
    context.drawImage(bitmap, left, top, width, height, 0, 0, width, height);
    return canvas.convertToBlob({ type: "image/png" });
  } finally {
    bitmap.close();
  }
}

export function previewClip(entry: Entry) {
  return entry.files?.[0] ? undefined : clips.get(entry.id);
}

export async function directorCover(id: string, signal: AbortSignal, full = false) {
  const key = /^director\/(style\d+)$/.exec(id)?.[1];
  if (!key) return "";
  const response = await fetch(base + "directorStyles/details/" + key + ".json", { signal });
  if (!response.ok) return "";
  const detail = await response.json();
  const path = detail.cards?.[0]?.image;
  if (!full && document.documentElement.hasAttribute("data-local-resources") && /^images\/card\d+(?:Variant\d+)?\.png$/.test(path))
    return base + "directorStyles/" + path.replace("images/", "thumbs/").replace(/\.png$/, ".jpg");
  return /^images\/card\d+(?:Variant\d+)?\.png$/.test(path) ? base + "directorStyles/" + path : "";
}

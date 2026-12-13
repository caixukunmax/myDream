import type { PlazaCategory, PlazaSelection } from "@toonflow/node-shared/plazaSelection";

export const cameraOptions = {
  相机: ["Auto", "Sony Venice", "Arri Alexa 35", "Arri Alexa 65", "Red V-Raptor", "Panavision DXL2", "Arricam LT", "ArriFlex 435", "IMAX Keighley", "IMAX Film Camera"],
  镜头: ["Auto", "Zeiss Ultra Prime", "Cooke SF 1.8x", "Canon K-35", "Cooke S4", "Cooke Panchro", "Arri Signature Prime", "Helios", "Panavision C-series", "Panavision Primo", "Hawk Class X"],
  焦距: ["Auto", "8mm", "14mm", "24mm", "35mm", "50mm", "75mm", "125mm"],
  光圈: ["Auto", "ƒ/1.4", "ƒ/4", "ƒ/11"],
};
export type CameraKey = keyof typeof cameraOptions;
export type CameraSettings = Partial<Record<CameraKey, string>>;
export type Guidance = Partial<Record<PlazaCategory, PlazaSelection>> & { 相机?: CameraSettings };
export const cameraKeys = Object.keys(cameraOptions) as CameraKey[];
const categories: PlazaCategory[] = ["风格", "配色", "构图", "节奏"];

export function cameraLabel(camera?: CameraSettings) {
  return cameraKeys.map(key => camera?.[key]).filter(Boolean).join(" · ");
}
export function guidanceText(value?: Guidance) {
  if (!value) return "";
  const lines: string[] = [];
  for (const key of categories) {
    const text = value[key]?.instruction;
    if (typeof text === "string" && text.trim()) {
      // 本地说明按普通文字提交，不允许预设创建画布引用或时长指令。
      lines.push(key + "：" + text.trim().replaceAll("{{", "｛｛").replace(/@(?=首帧|时长)/g, "＠"));
    }
  }
  const camera = value.相机;
  const lens = cameraLabel(camera);
  if (lens) {
    const depth = camera?.光圈 === "ƒ/1.4" ? "浅景深，背景柔和虚化" : camera?.光圈 === "ƒ/11" ? "大景深，前后景清晰" : "";
    const focal = parseInt(camera?.焦距 ?? "");
    const framing = focal <= 14 ? "超广角透视" : focal >= 75 ? "长焦压缩空间" : "";
    lines.push("摄影参考：" + [lens, framing, depth].filter(Boolean).join("，"));
  }
  return lines.join("\n");
}

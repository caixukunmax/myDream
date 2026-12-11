import type { Provider } from "@toonflow/providers";
import { getConfig } from "./config";
import { engineJson } from "./transport";

export const h3Frames = Array.from({ length: 37 }, (_, index) => 107 + 17 * index);
export const h3Durations = h3Frames.map(frames => Math.floor(frames * 1000 / 24) / 1000);
export const localModelLabels: Record<string, string> = { mossT2i: "MOSS 生图", qwenEdit: "Qwen 图片编辑", h3Full1130: "H3 视频生成", drama3Design: "Drama3 音色设计", drama3Clone: "Drama3 参考音色合成" };
const seedRule = { type: "inputNumber", field: "seed", title: "种子", value: 1, props: { min: 0, max: 2147483647, precision: 0 } };
export const h3ReferenceMode = ["imageReference:9", "videoReference:3", "audioReference:3"] as `${"image" | "video" | "audio"}Reference:${number}`[];
export const h3ModeOptions: NonNullable<Provider["models"][number]["videoModeOptions"]> = [
  { mode: "text", label: "文生视频", description: "仅使用提示词生成带声音的视频。" },
  { mode: "endFrameOptional", label: "首尾帧", frameRole: "either", description: "在首帧、尾帧槽位中至少放一张图片；可只用首帧、只用尾帧，或同时使用两张。" },
  { mode: h3ReferenceMode, label: "全能参考", optionalFirstFrame: true, maxReferences: 12, description: "可将一张已引用图片锁定为首帧，同时使用音色等参考；含首帧最多 9 张图片、3 段视频、3 条音频，合计最多 12 个素材；视频与音频各自总时长不超过 15 秒。" },
];
export async function localProviderSource() {
  const { config } = await getConfig();
  const models: Provider["models"] = [];
  if (config.comfy.enabled) models.push(
    { id: "mossT2i", label: "MOSS · 本地生图", type: "image", mode: ["text"], imageRatios: ["1:1", "16:9", "9:16", "4:3", "3:4"], imageSizes: ["2K", "4K"], rules: [seedRule] },
    { id: "qwenEdit", label: "Qwen Image Edit · 本地", type: "image", mode: ["singleImage", "multiReference"], imageRatios: ["1:1", "16:9", "9:16", "4:3", "3:4"], imageSizes: ["2K", "4K"], rules: [seedRule] },
    { id: "h3Full1130", label: "H3 Full · 1130 本地", type: "video", mode: h3ModeOptions.map(item => item.mode), videoModeOptions: h3ModeOptions, audio: true,
      durationResolutionMap: [{ duration: h3Durations, resolution: ["576p"], ratio: ["16:9", "9:16"] }], rules: [seedRule,
        { type: "switch", field: "audioDriver", title: "音频驱动", value: false, info: "全能参考中连接一条正式配音，固定声音并驱动画面；配音后补静音，不再作为音色参考。" },
      ] },
  );
  if (config.drama3.enabled) {
    let voices: { title: string; voice: string }[] = [];
    try {
      const data = await engineJson(config.drama3.baseUrl, "/api/voices", undefined, undefined, 3000);
      voices = (data.voices ?? []).filter((voice: any) => typeof voice.id === "string").map((voice: any) => ({ title: String(voice.name || voice.id), voice: voice.id }));
    } catch { /* 离线时仍保留模型入口，生成前检查连接。 */ }
    models.push({ id: "drama3Design", label: "Drama3 · 音色设计", type: "audio", rules: [
      { type: "input", field: "voiceDescription", title: "音色描述", value: "", props: { type: "textarea", rows: 3 } },
      { type: "input", field: "direction", title: "表演指令", value: "", props: { type: "textarea", rows: 2 } },
    ] }, { id: "drama3Clone", label: "Drama3 · 参考音色合成", type: "audio", voices, rules: [
      { type: "input", field: "referenceText", title: "参考音频转写", value: "", info: "留空时自动读取本项目 Drama3 生成音频对应的原台词；导入、替换或修改过的音频需填写准确转写。手动填写优先。", props: { type: "textarea", rows: 3, placeholder: "本项目生成的音频可留空；其他音频填写准确转写" } },
      { type: "input", field: "direction", title: "表演指令", value: "", props: { type: "textarea", rows: 2 } },
    ] });
  }
  const definition = { id: "localEngines", label: "本地引擎", version: "1.0.0", rules: [], models,
    readme: "连接独立安装的 ComfyUI 与 Drama3 Studio。在本地引擎面板配置地址和安装目录；任务结果保存到当前项目。" };
  return `export default ${JSON.stringify(definition).slice(0, -1)},
    async generateImage(request) { return this.tool.localEngine.generate('image', request); },
    async generateVideo(request) { return this.tool.localEngine.generate('video', request); },
    async generateAudio(request) { return this.tool.localEngine.generate('audio', request); },
    async resumeTask(data) { return this.tool.localEngine.resume(data); }
  };`;
}

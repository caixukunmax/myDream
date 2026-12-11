<template>
  <el-popover trigger="click" placement="top-start" width="260" :disabled="disabled || !modes.length" :showArrow="false">
    <template #reference><el-button class="modeButton" text size="small" :disabled="disabled || !modes.length" aria-label="选择视频生成模式"><icon-text-size :size="15" />{{ selectedMode?.label || '生成模式' }}<icon-chevron-down :size="12" /></el-button></template>
    <div class="generationSettings nodrag nopan nowheel" @pointerdown.stop @mousedown.stop @keydown.stop>
      <el-select v-model="mode" :disabled="disabled" :teleported="false" aria-label="视频生成模式"><el-option v-for="item in modes" :key="item.value" :value="item.value" :label="item.label" :disabled="item.disabled" /></el-select>
      <div v-if="selectedMode?.description" class="modeDescription">{{ selectedMode.description }}</div>
    </div>
  </el-popover>
  <el-popover v-model:visible="settingsVisible" trigger="click" placement="top-start" width="min(340px, calc(100vw - 24px))" :disabled="disabled" :showArrow="false" :popperStyle="{ padding: '14px' }">
    <template #reference>
      <el-button class="settingsButton" text size="small" :disabled="disabled" :aria-expanded="settingsVisible" aria-label="视频生成设置">
        <span class="ratioShape" :style="ratioStyle(ratio)" aria-hidden="true" />
        <span>{{ [ratio === 'adaptive' ? '自适应' : ratio, resolution, duration && !retake ? `${duration}秒` : ''].filter(Boolean).join(' · ') || '参数' }}</span>
        <component :is="settingsVisible ? IconChevronDown : IconChevronUp" :size="14" aria-hidden="true" />
      </el-button>
    </template>
    <div class="generationSettings nodrag nopan nowheel" @pointerdown.stop @mousedown.stop @dblclick.stop @keydown.stop @wheel.stop>
      <div v-if="durations.length || resolutions.length" class="outputOptions">
        <div v-if="durations.length" class="outputField">
          <div class="sectionLabel">时长</div>
          <el-select v-model="duration" :disabled="disabled" :teleported="false" aria-label="视频时长">
            <el-option v-for="item in durations" :key="item" :value="item" :label="`${item}秒`" />
          </el-select>
        </div>
        <div v-if="resolutions.length" class="outputField">
          <div class="sectionLabel">分辨率</div>
          <el-select v-model="resolution" :disabled="disabled" :teleported="false" aria-label="视频分辨率">
            <el-option v-for="item in resolutions" :key="item" :value="item" :label="item" />
          </el-select>
        </div>
      </div>
      <div v-if="ratios.length && !retake" class="sectionLabel">视频比例</div>
      <div v-if="ratios.length && !retake" class="ratioOptions" role="group" aria-label="视频比例">
        <el-button v-for="item in ratios" :key="item" class="ratioButton" :disabled="disabled" :aria-label="`比例 ${item}`" :aria-pressed="ratio === item" @click="ratio = item">
          <span class="ratioContent">
            <span class="ratioShape" :style="ratioStyle(item)" aria-hidden="true" />
            <span>{{ item === 'adaptive' ? '自适应' : item }}</span>
          </span>
        </el-button>
      </div>
      <modelForm v-model="other" :rules="model?.rules" :disabled="disabled" />
    </div>
  </el-popover>
  <el-button v-if="model?.audio === 'optional'" class="audioButton" text size="small" :disabled="disabled" :aria-pressed="generateAudio" :title="generateAudio ? '生成声音：已开启' : '生成声音：已关闭'" aria-label="切换生成声音" @click="generateAudio = !generateAudio"><component :is="generateAudio ? IconVolume : IconVolumeOff" :size="16" /></el-button>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { ElButton, ElPopover, ElSelect, ElOption } from "element-plus";
import { IconChevronDown, IconChevronUp, IconTextSize, IconVolume, IconVolumeOff } from "@tabler/icons-vue";
import type { NodeMediaModel } from "@toonflow/nodes-scaffold/runtime";
import modelForm from "@toonflow/node-shared/modelForm";

// 片段重拍的时长由选区决定、比例跟随原视频，不提供这两项选择。
const props = defineProps<{ model?: NodeMediaModel; disabled?: boolean; ratios: string[]; matchingModes: (string | string[])[]; retake?: boolean }>();
const settingsVisible = ref(false);
const duration = defineModel<number | undefined>("duration", { required: true });
const resolution = defineModel<string>("resolution", { required: true });
const ratio = defineModel<string>("ratio", { required: true });
const mode = defineModel<string>("mode", { required: true });
const generateAudio = defineModel<boolean>("generateAudio", { required: true });
const other = defineModel<Record<string, unknown>>("other", { required: true });
const modeLabels: Record<string, string> = {
  text: "文生视频", singleImage: "单图参考", startEndRequired: "首尾帧（必填）", endFrameOptional: "首尾帧", startFrameOptional: "首尾帧（首帧可选）",
};
const modes = computed(() => (props.model?.mode ?? []).map(item => {
  const value = JSON.stringify(item);
  const option = props.model?.videoModeOptions?.find(option => JSON.stringify(option.mode) === value);
  const kinds = Array.isArray(item) ? item.map(value => value.split("Reference:")[0]) : [];
  const referenceLabel = kinds.includes("audio") && kinds.includes("video") ? "全能参考" : kinds.includes("video") ? "图像与视频参考" : kinds.includes("audio") ? "图像与音频参考" : "多图参考";
  const description = Array.isArray(item) ? item.map(value => {
    const [kind, limit] = value.split("Reference:");
    return `${({ image: "图片", video: "视频", audio: "音频" } as Record<string, string>)[kind] ?? kind}最多 ${limit} 个`;
  }).join(" · ") : ({ startEndRequired: "需要两张图片，按引用顺序分别作为首帧、尾帧。", endFrameOptional: "需要 1–2 张图片：第一张为首帧，第二张为尾帧。", startFrameOptional: "一张图片作为尾帧；两张图片按顺序作为首帧、尾帧。" } as Record<string, string>)[item];
  return { value, label: option?.label ?? (Array.isArray(item) ? referenceLabel : modeLabels[item] ?? item), description: option?.description ?? description,
    disabled: !props.matchingModes.some(mode => JSON.stringify(mode) === value) };
}));
const selectedMode = computed(() => modes.value.find(item => item.value === mode.value));
const mappings = computed(() => props.model?.durationResolutionMap ?? []);
const durations = computed(() => props.retake ? [] : [...new Set(mappings.value.flatMap(item => item.duration))].sort((a, b) => a - b));
const resolutions = computed(() => resolutionsFor(duration.value));

function resolutionsFor(value: number | undefined) {
  return [...new Set(mappings.value.filter(item => value !== undefined && item.duration.includes(value)).flatMap(item => item.resolution))];
}

function ratioStyle(value: string) {
  const [width, height] = value.split(":").map(Number);
  const aspect = width / height;
  if (!Number.isFinite(aspect) || aspect <= 0) return { display: "none" };
  return { width: `${16 * Math.min(aspect, 1)}px`, height: `${16 * Math.min(1 / aspect, 1)}px` };
}
</script>

<style scoped lang="scss">
.ratioShape {
  display: inline-block;
  flex-shrink: 0;
  border: 1px solid currentColor;
  border-radius: 2px;
  box-sizing: border-box;
}

.settingsButton, .modeButton, .audioButton {
  flex-shrink: 0;
  margin: 0;
  padding: 4px 6px;
  height: 28px;
  :deep(> span) { gap: 6px; }
}

.generationSettings {
  text-align: left;

  .sectionLabel {
    margin-bottom: 8px;
    color: var(--el-text-color-secondary);
    font-size: 12px;
    font-weight: 500;
  }

  > .el-select { margin-bottom: 14px; }

  .modeDescription {
    margin: -4px 0 14px;
    color: var(--el-text-color-secondary);
    font-size: 12px;
    line-height: 1.6;
  }

  .outputOptions {
    display: flex;
    gap: 12px;
    margin-bottom: 14px;
    .outputField { flex: 1; min-width: 0; }
  }

  .ratioOptions {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 8px;

    .ratioButton {
      height: 60px;
      margin: 0;
      padding: 8px 4px;
      color: var(--el-text-color-secondary);
      --el-button-bg-color: var(--el-fill-color-light);
      --el-button-hover-bg-color: var(--el-fill-color);
      --el-button-hover-text-color: var(--el-text-color-primary);
      --el-button-hover-border-color: var(--el-border-color-darker);

      &[aria-pressed="true"] {
        color: var(--el-text-color-primary);
        border-color: var(--el-text-color-regular);
        background: var(--el-fill-color);
      }

      .ratioContent {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 8px;
        font-size: 12px;
      }
    }
  }

}
</style>

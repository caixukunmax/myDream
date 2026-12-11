<template>
  <el-popover trigger="click" placement="top-start" :width="310" :showArrow="false">
    <template #reference>
      <el-button text :disabled="disabled" aria-label="补静音设置" @click.stop>补静音{{ enabled ? ` · ${seconds}秒` : '' }}</el-button>
    </template>
    <div class="audioPaddingSettings nodrag nopan nowheel" @pointerdown.stop @mousedown.stop @dblclick.stop @keydown.stop @wheel.stop>
      <div class="settingRow"><span>自动补静音</span><el-switch :modelValue="enabled" aria-label="自动补静音" @update:modelValue="saveEnabled" /></div>
      <div class="settingRow"><span>最短时长（秒）</span><el-input-number :modelValue="seconds" :min="0.1" :max="600" :step="0.1" :precision="1" controlsPosition="right" aria-label="补静音目标秒数" @update:modelValue="saveSeconds" /></div>
      <p>不足时只在末尾补静音，超过则保持原时长。设置在当前浏览器保存，所有音频节点共用，自动用于之后的生成和导入。</p>
      <el-button :disabled="disabled || !hasAudio" :loading="processing" @click.stop="$emit('apply')">将当前音频补至 {{ seconds }} 秒</el-button>
      <p>已有音频需点击应用，原文件保留。</p>
    </div>
  </el-popover>
</template>

<script setup lang="ts">
import { ElButton, ElInputNumber, ElMessage, ElPopover, ElSwitch } from "element-plus";
import { useAudioPaddingSettings } from "../useAudioPadding";
defineProps<{ disabled?: boolean; hasAudio?: boolean; processing?: boolean }>();
defineEmits<{ apply: [] }>();
const { enabled, seconds } = useAudioPaddingSettings();
function saveEnabled(value: string | number | boolean) {
  try { enabled.value = Boolean(value); }
  catch { ElMessage.error("补静音设置保存失败，请检查浏览器存储权限"); }
}
function saveSeconds(value: number | undefined) {
  if (value === undefined) return;
  try { seconds.value = value; }
  catch { ElMessage.error("目标需为 0.1–600 秒；请检查浏览器存储权限"); }
}
</script>

<style scoped lang="scss">
.audioPaddingSettings {
  .settingRow { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 12px; }
  .el-input-number { width: 130px; }
  p { color: var(--el-text-color-secondary); font-size: 12px; line-height: 1.6; margin: 10px 0; }
}
</style>

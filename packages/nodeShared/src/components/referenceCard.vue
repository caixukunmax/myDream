<template>
  <div ref="card" class="referenceItem" role="group" :title="item.dataType === 'AUDIO' ? undefined : title" :aria-label="title" :aria-busy="preparingPreview" @pointerdown="audioVisible = false" @focus.self="audioVisible = item.dataType === 'AUDIO'" @focusout="closeAudioOnFocusOut" @keydown.esc.stop="audioVisible = false" @keydown.enter.self.stop.prevent="openPreview" @keydown.space.self.stop.prevent="openPreview">
    <el-popover
      v-if="item.dataType === 'AUDIO'"
      v-model:visible="audioVisible"
      :virtualRef="card"
      virtualTriggering
      trigger="hover"
      :triggerKeys="[]"
      placement="top-start"
      :width="300"
      :showAfter="250"
      :hideAfter="180"
      :showArrow="false"
      :popperStyle="{ maxWidth: 'calc(100vw - 24px)' }">
      <div ref="audioPanel" class="referenceAudio nodrag nopan nowheel" role="group" :aria-label="`参考音频试听：${sourceName || index}`" @pointerdown.stop @mousedown.stop @click.stop @dblclick.stop @wheel.stop @focusout="closeAudioOnFocusOut" @keydown.stop @keydown.esc="audioVisible = false">
        <div class="audioTitle">{{ sourceName || `参考音频 ${index}` }}</div>
        <audio v-if="audioVisible && mediaSrc && !preparingPreview && !previewError" ref="audio" :src="mediaSrc" controls preload="metadata" aria-label="参考音频试听" @loadeddata="handleLoaded" @error="handleError" />
        <div v-else class="audioStatus" :role="previewError ? 'alert' : 'status'">{{ previewError || (preparingPreview ? '正在生成兼容预览…' : '正在读取参考音频…') }}</div>
      </div>
    </el-popover>
    <el-image
      v-if="item.dataType === 'IMAGE' && mediaSrc && !preparingPreview && !previewError"
      ref="imageRef"
      class="preview"
      :src="mediaSrc"
      :previewSrcList="[mediaSrc]"
      previewTeleported
      fit="cover"
      :alt="`预览引用 ${index}`"
      draggable="false"
      @click.stop
      @load="handleLoaded"
      @error="handleError" />
    <video
      v-else-if="item.dataType === 'VIDEO' && mediaSrc && !preparingPreview && !previewError"
      class="preview"
      :src="mediaSrc"
      preload="auto"
      muted
      playsinline
      aria-hidden="true"
      @loadedmetadata="readDuration"
      @loadeddata="readVideoPreview"
      @error="handleError" />
    <component v-else :is="itemIcon" class="typeIcon" :size="21" aria-hidden="true" />
    <el-button
      class="removeButton nodrag nopan"
      :icon="IconX"
      circle
      :aria-label="`删除引用 ${index}`"
      title="删除引用"
      @pointerdown.stop
      @mousedown.stop
      @dblclick.stop
      @click.stop="emit('remove')" />
    <span class="indexBadge" aria-hidden="true">{{ index }}</span>
    <div v-if="item.dataType === 'VIDEO' && mediaSrc && !preparingPreview && !previewError" class="videoInfo" aria-hidden="true">
      <icon-player-play :size="12" />
      <span v-if="duration">{{ duration }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { useVueFlow } from "@vue-flow/core";
import { ElButton, ElImage, ElPopover } from "element-plus";
import { IconX, IconFileText, IconPhoto, IconVideo, IconMusic, IconPlayerPlay } from "@tabler/icons-vue";
import { useNodeFiles } from "@toonflow/nodes-scaffold/workspaceFiles";
import type { NodeData } from "@toonflow/nodes-scaffold/connection";
import type { NodeInputValue } from "@toonflow/nodes-scaffold/values";
import { useMediaPreview } from "../mediaPreview";

const props = defineProps<{ item: NodeInputValue; index: number }>();
const emit = defineEmits<{ remove: []; preview: [url: string]; videoDuration: [seconds: number | undefined] }>();
const { findNode } = useVueFlow();
const card = ref<HTMLDivElement>();
const audioPanel = ref<HTMLDivElement>();
const audio = ref<HTMLAudioElement>();
const audioVisible = ref(false);
const imageRef = ref<InstanceType<typeof ElImage>>();
const previewReadError = ref("");
const duration = ref("");
const videoThumbnail = ref("");
const media = computed(() => props.item.value !== undefined && (props.item.dataType === "IMAGE" || props.item.dataType === "VIDEO" || (props.item.dataType === "AUDIO" && audioVisible.value)) ? { ...props.item.value } : undefined);
const itemIcon = computed(() => props.item.dataType === "IMAGE" ? IconPhoto : props.item.dataType === "VIDEO" ? IconVideo : props.item.dataType === "AUDIO" ? IconMusic : IconFileText);
const sourceName = computed(() => findNode<NodeData>(props.item.source)?.data.label?.trim() || "");
const title = computed(() => {
  const name = props.item.dataType === "IMAGE" || props.item.dataType === "VIDEO" || props.item.dataType === "AUDIO" ? sourceName.value : "";
  const content = props.item.value === undefined ? "暂无内容" : props.item.dataType === "STRING" ? props.item.value : props.item.dataType === "FILE" ? props.item.value.url.split(/[\\/]/).pop() || "文件" : props.item.dataType === "VIDEO" ? "视频" : props.item.dataType === "AUDIO" ? "音频" : "图片";
  const status = previewError.value || (preparingPreview.value ? "正在生成兼容预览…" : "");
  return `引用 ${props.index}：${name ? `${name}（${content}）` : content}${status ? `（${status}）` : ""}`;
});

watch(media, () => {
  previewReadError.value = "";
  duration.value = "";
  videoThumbnail.value = "";
});
const { useFileUrl } = useNodeFiles();
const previewUrl = useFileUrl(media, error => {
  previewReadError.value = error instanceof Error ? error.message : "读取引用文件失败";
});
const { src: mediaSrc, preparing: preparingPreview, error: mediaError, handleError, handleLoaded } = useMediaPreview(previewUrl, () => props.item.dataType === "VIDEO" ? "video" : props.item.dataType === "AUDIO" ? "audio" : "image");
const previewError = computed(() => previewReadError.value || mediaError.value);
watch(mediaSrc, () => {
  duration.value = "";
  videoThumbnail.value = "";
  if (props.item.dataType === "VIDEO") emit("videoDuration", undefined);
}, { flush: "sync" });

watch([mediaSrc, previewError, preparingPreview, videoThumbnail], ([url, error, preparing, thumbnail]) => {
  emit("preview", error || preparing || props.item.dataType === "AUDIO" ? "" : props.item.dataType === "VIDEO" ? thumbnail : url);
}, { immediate: true });
watch(audioVisible, visible => { if (!visible) audio.value?.pause(); }, { flush: "sync" });
onBeforeUnmount(() => { audio.value?.pause(); emit("preview", ""); });

function openPreview() {
  if (props.item.dataType === "AUDIO") audioVisible.value = !audioVisible.value;
  else imageRef.value?.showPreview();
}

function closeAudioOnFocusOut(event: FocusEvent) {
  // ACT: 原生音频控件会接管焦点，焦点在缩略块与浮窗之间移动时保留试听。
  const target = event.relatedTarget;
  if (target instanceof Node && (card.value?.contains(target) || audioPanel.value?.contains(target))) return;
  audioVisible.value = false;
}

function readVideoPreview(event: Event) {
  const video = event.currentTarget as HTMLVideoElement;
  if (!handleLoaded(event)) { videoThumbnail.value = ""; return; }
  const canvas = document.createElement("canvas");
  const scale = 96 / Math.max(video.videoWidth, video.videoHeight);
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
  const context = canvas.getContext("2d");
  if (!context) return;
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  videoThumbnail.value = canvas.toDataURL("image/webp");
}

function readDuration(event: Event) {
  const seconds = (event.currentTarget as HTMLVideoElement).duration;
  if (!Number.isFinite(seconds) || seconds < 0) return;
  emit("videoDuration", seconds);
  const totalSeconds = Math.floor(seconds);
  duration.value = `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, "0")}`;
}
</script>

<style scoped>
.referenceAudio {
  display: grid;
  gap: 10px;

  .audioTitle {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--el-text-color-primary);
    font-size: 12px;
  }

  audio { display: block; width: 100%; height: 40px; }
  .audioStatus { color: var(--el-text-color-secondary); font-size: 12px; }
}

.referenceItem {
  position: relative;
  display: grid;
  place-items: center;
  flex-shrink: 0;
  box-sizing: border-box;
  width: 48px;
  height: 48px;
  overflow: hidden;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-border-radius-base, 8px);
  background: var(--el-fill-color-light);
  color: var(--el-text-color-secondary);
  cursor: grab;
  user-select: none;

  &:active {
    cursor: grabbing;
  }

  &.referenceGhost {
    opacity: 0.35;
  }

  &:focus-visible {
    outline: 2px solid var(--el-color-primary);
    outline-offset: -2px;
  }

  .preview {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .removeButton {
    position: absolute;
    top: 2px;
    right: 2px;
    width: 18px;
    height: 18px;
    padding: 0;
    margin: 0;
  }

  .indexBadge {
    position: absolute;
    top: 2px;
    left: 2px;
    min-width: 13px;
    padding: 0 2px;
    border-radius: 3px;
    background: var(--el-bg-color-overlay);
    color: var(--el-text-color-primary);
    font-size: 9px;
    line-height: 13px;
    text-align: center;
  }

  .videoInfo {
    position: absolute;
    right: 0;
    bottom: 0;
    left: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 2px;
    padding: 2px 3px;
    background: color-mix(in srgb, var(--el-bg-color-overlay) 85%, transparent);
    color: var(--el-text-color-primary);
    font-size: 9px;
    line-height: 12px;
  }
}
</style>

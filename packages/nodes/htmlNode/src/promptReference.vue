<template>
  <el-popover :placement="placement || 'top-start'" effect="light" :visible="opened" :appendTo="previewContainer" :fallbackPlacements="fallbackPlacements || ['bottom-start']" :width="340" :showArrow="true" :triggerKeys="[]" :persistent="false" :popperStyle="{ maxWidth: 'calc(100vw - 24px)', background: '#fff', color: '#263142' }" @show="visible = true" @hide="visible = false">
    <template #reference><span ref="trigger" class="promptReference" :class="{ unresolved: matches.length !== 1, plainTrigger: plain }" :tabindex="editing ? -1 : 0" :aria-label="`预览素材：${name}`" @mouseenter="enterPreview" @mouseleave="leavePreview" @focus="enterPreview(true)" @blur="leaveFocus"><slot>{{ text }}</slot></span></template>
    <div ref="panel" class="referencePreview" role="group" :aria-label="`素材预览：${name}`" @mouseenter="holdPreview" @mouseleave="leavePreview" @focusin="holdPreview" @focusout="leaveFocus" @click.stop @pointerdown.stop @keydown.stop @keydown.esc="closePreview">
      <strong>{{ name }}</strong>
      <div v-if="reference" class="previewContent" :class="{ audio: reference.kind === 'audio' }">
        <img v-if="src && !status && reference.kind === 'image'" :src="src" :alt="name" @load="handleLoaded" @error="handleError">
        <video v-else-if="src && !status && reference.kind === 'video'" :src="src" controls playsinline preload="metadata" :aria-label="`播放视频：${name}`" @loadeddata="handleLoaded" @error="handleError" />
        <audio v-else-if="src && !status && reference.kind === 'audio'" :src="src" controls preload="metadata" :aria-label="`播放音频：${name}`" @loadeddata="handleLoaded" @error="handleError" />
        <p v-else role="status">{{ status || '正在读取素材…' }}</p>
      </div>
      <p v-else-if="matches.length !== 1" role="status">{{ matches.length ? '存在多个同名素材，请使用唯一的素材名称。' : '未找到对应素材，请核对名称及素材是否可用。' }}</p>
    </div>
  </el-popover>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { ElPopover } from "element-plus";
import type { WorkspaceFiles } from "@toonflow/nodes-scaffold/runtime";
import { useMediaPreview } from "@toonflow/node-shared/mediaPreview";
import { workspacePath, type PromptMedia } from "./artifact";

const props = defineProps<{ name: string; text: string; matches: PromptMedia[]; files: WorkspaceFiles; editing: boolean; plain?: boolean; placement?: "top-start" | "right-start"; fallbackPlacements?: ("bottom-start" | "left-start" | "top-start" | "right-start")[] }>();
const opened = ref(false);
const visible = ref(false);
const trigger = ref<HTMLElement>();
const panel = ref<HTMLElement>();
let showTimer: ReturnType<typeof setTimeout> | undefined;
let hideTimer: ReturnType<typeof setTimeout> | undefined;
const previewContainer = ref<HTMLElement>(document.body);
const original = ref("");
const readError = ref("");
const reference = computed(() => props.matches.length === 1 ? props.matches[0] : undefined);
const { src, preparing, error, handleError, handleLoaded } = useMediaPreview(original, () => reference.value?.kind || "image");
const status = computed(() => readError.value || error.value || (preparing.value ? "正在准备兼容预览…" : ""));
function setPreviewContainer() { previewContainer.value = document.fullscreenElement instanceof HTMLElement ? document.fullscreenElement : document.body; }
function clearTimers() { clearTimeout(showTimer); clearTimeout(hideTimer); }
function enterPreview(immediate: boolean | MouseEvent = false) {
  clearTimers(); setPreviewContainer();
  if (immediate === true) opened.value = true;
  else if (!opened.value) showTimer = setTimeout(() => { opened.value = true; }, 180);
}
function holdPreview() { clearTimers(); }
function leavePreview() { clearTimers(); hideTimer = setTimeout(() => { opened.value = false; }, 220); }
function closePreview() { clearTimers(); opened.value = false; }
function containsTarget(target: Node) { return !!(trigger.value?.contains(target) || panel.value?.contains(target)); }
function interactingWithPreview() { return !!panel.value?.matches(":hover, :focus-within"); }
function leaveFocus(event: FocusEvent) { if (!(event.relatedTarget instanceof Node) || !containsTarget(event.relatedTarget)) leavePreview(); }
function hitTest(x: number, y: number) { return [...(trigger.value?.getClientRects() || [])].some(rect => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom); }
onBeforeUnmount(clearTimers);
defineExpose({ enterPreview, leavePreview, hitTest, containsTarget, interactingWithPreview });

watch([visible, reference, () => props.files], async ([shown, media], _previous, onCleanup) => {
  original.value = ""; readError.value = "";
  if (!shown || !media) return;
  let cancelled = false;
  let blobUrl = "";
  let shared: ReturnType<NonNullable<WorkspaceFiles["acquireUrl"]>> | undefined;
  onCleanup(() => { cancelled = true; shared?.release(); if (blobUrl) URL.revokeObjectURL(blobUrl); });
  try {
    const path = workspacePath(media.path);
    shared = props.files.acquireUrl?.(path, media.mimeType);
    const url = shared ? await shared.url : URL.createObjectURL(new Blob([await props.files.read(path)], { type: media.mimeType }));
    if (!shared) blobUrl = url;
    if (cancelled) { if (blobUrl) URL.revokeObjectURL(blobUrl); return; }
    original.value = url;
  } catch (cause) { if (!cancelled) readError.value = cause instanceof Error ? cause.message : "素材读取失败"; }
}, { immediate: true });
</script>

<style scoped lang="scss">
.promptReference { color: #355fd4; background: #eef3ff; border-radius: 3px; text-decoration: underline dotted; text-underline-offset: 3px; cursor: help; &:focus-visible { outline: 2px solid #5274e4; } &.unresolved { color: #946317; background: #fff7e6; } &.plainTrigger { display: block; color: inherit; background: transparent; text-decoration: none; cursor: inherit; } }
.referencePreview { display: grid; gap: 10px; color: #263142;
  strong { font-size: 13px; font-weight: 600; overflow-wrap: anywhere; }
  .previewContent { display: flex; align-items: center; justify-content: center; height: max(80px, min(210px, calc(100dvh - 160px))); &.audio { height: 48px; }
    img,video { display: block; width: 100%; height: 100%; object-fit: contain; background: #f2f4f8; border-radius: 6px; }
    audio { display: block; width: 100%; height: 42px; }
  }
  p { margin: 0; font-size: 12px; color: #7a8596; }
}
</style>

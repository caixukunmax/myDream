<template>
  <div class="preview" :class="{ full, film: entry.source === '影视风格' }" :style="background">
    <template v-if="src && !failed">
      <video v-if="video" :key="src" :src="src" :controls="full" :autoplay="full ? !!clip : play" :muted="!!clip || !full" loop playsinline
        :preload="sheet && !full && !play ? 'none' : 'metadata'" @error="failed = true"
        @loadeddata="videoReady = true" @mouseenter="hover" @mouseleave="leave" @timeupdate="update" />
      <img v-else :src="src" alt="" loading="lazy" decoding="async" @error="failed = true" />
    </template>
    <div v-if="(sheet && (!videoReady || failed)) || (entry.guide && (!file || illustrate))" class="frame">
      <div v-if="sheet" class="still" :style="sheet.style" />
      <svg v-if="entry.guide" viewBox="0 0 160 90" preserveAspectRatio="none" aria-hidden="true">
        <path :d="entry.guide" fill="none" stroke="#ffffffce" stroke-width=".65" stroke-dasharray="2 1.8" />
      </svg>
    </div>
    <span v-if="failed && (file || clip)" class="hint">{{ file ? '文件不可用，请重新导入' : '无法播放预览' }}</span>
    <span v-else-if="!file && !sheet && !clip && !entry.guide && (!entry.colors || entry.approximate)" class="hint">{{ label || (entry.approximate ? '近似色' : '待导入') }}</span>
    <div v-if="entry.colors" class="swatches"><i v-for="(color, i) in entry.colors" :key="i" :style="{ backgroundColor: color }" /></div>
    <div v-if="entry.kind === '节奏' && !full && video" class="progress"><i v-for="n in 3" :key="n"><b :style="{ width: Math.min(100, Math.max(0, (progress * 3 - n + 1) * 100)) + '%' }" /></i></div>
    <icon-box v-if="entry.kind === '特效' && !full" class="cube" :size="15" />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { IconBox } from "@tabler/icons-vue";
import { directorCover, previewClip, previewImageBlob, previewSheet } from "./previewMedia";
import { getMediaMimeType } from "@mydream/node-shared/mediaTypes";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import type { Entry } from "./catalog";

const props = defineProps<{ entry: Entry; index?: number; full?: boolean; play?: boolean; label?: string; illustrate?: boolean }>();
const file = computed(() => props.entry.files?.[props.index ?? 0]);
const sheet = computed(() => previewSheet(props.entry));
const clip = computed(() => previewClip(props.entry));
const video = computed(() => !!clip.value || !!file.value && /\.(mp4|webm|mov|m4v)$/i.test(file.value.path));
const background = computed(() => {
  const colors = props.entry.colors;
  if (!colors?.length || file.value) return {};
  return { backgroundImage: "radial-gradient(ellipse at 72% 18%, " + colors.at(-1) + "99, transparent 58%), linear-gradient(145deg," + colors.join(",") + ")" };
});
const src = ref(""), failed = ref(false), progress = ref(0);
const videoReady = ref(false);
const canCopyImage = computed(() => !!sheet.value || (!failed.value && !video.value && !!src.value));
defineExpose({ canCopyImage, imageBlob: () => previewImageBlob(sheet.value, props.entry.hasDirectorCover && !file.value ? src.value.replace("/thumbs/", "/images/").replace(/\.jpg$/, ".png") : src.value) });
watch([file, () => props.entry.id], async ([value, id], _, cleanup) => {
  src.value = clip.value || "";
  videoReady.value = false;
  failed.value = false;
  progress.value = 0;
  if (!value) {
    if (props.entry.hasDirectorCover) {
      const controller = new AbortController();
      cleanup(() => controller.abort());
      const cover = await directorCover(id, controller.signal, props.full).catch(() => "");
      if (!controller.signal.aborted) src.value = cover;
    }
    return;
  }
  let active = true;
  const link = useWorkspaceFiles(value.directory).acquireUrl(value.path, getMediaMimeType({ name: value.path, type: "" }));
  cleanup(() => { active = false; link.release(); });
  try {
    const url = await link.url;
    if (active) src.value = url;
  } catch { if (active) failed.value = true; }
}, { immediate: true });
function hover(e: Event) {
  if (!props.full) void (e.target as HTMLVideoElement).play().catch(() => {});
}
function leave(e: Event) {
  if (!props.full && !props.play) (e.target as HTMLVideoElement).pause();
}
function update(e: Event) {
  const player = e.target as HTMLVideoElement;
  progress.value = player.duration ? player.currentTime / player.duration : 0;
}
</script>

<style scoped lang="scss">
.preview {
  container-type: size;
  .frame { position:absolute; width:max(100cqw, 177.778cqh); aspect-ratio:16/9; pointer-events:none; overflow:hidden;
    .still { position:absolute; inset:0; background-repeat:no-repeat; }
    svg { filter:drop-shadow(0 1px 1px #000a); }
  }
  &.full .frame { width:min(100cqw, 177.778cqh); }
  height: 100%; width: 100%; display: grid; place-items: center; overflow: hidden; border-radius: inherit; position: relative;
  background: radial-gradient(ellipse at 55% 15%, #353535, #202020 85%); color: #999; font-size: 12px;
  img, video, svg:not(.cube) { position: absolute; width: 100%; height: 100%; inset: 0; object-fit: cover; }
  &.full { background: #0c0c0c; img, video { object-fit: contain; } }
  .hint { position: relative; font-size: 12px; padding: 4px 7px; border-radius: 6px; white-space: normal; text-align: center; }
  &:has(.swatches) .hint { color: #eee; background: #1118; font-size: 11px; }
  .swatches, .progress { display: flex; position: absolute; inset: auto 0 0; height: min(20px, 20%); i { flex: 1; } }
  .progress { inset: auto 9% 5%; height: 4px; gap: 3px;
    i { background: #ffffff30; overflow: hidden; border-radius: 4px; }
    b { display: block; background: #00cbea; height: 100%; }
  }
  .cube { position: absolute; right: 8px; top: 8px; background: #0005; border-radius: 8px; padding: 5px; color: #eee; box-sizing: content-box; }
}
</style>

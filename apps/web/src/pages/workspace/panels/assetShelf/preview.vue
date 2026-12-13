<template>
  <div ref="host" class="preview" :class="{ full }">
    <span v-if="item.kind === '文件夹'" class="folder"></span>
    <span v-else-if="failed" class="unavailable">文件不可用</span>
    <template v-else-if="url">
      <template v-if="item.kind === '图片'">
        <img v-if="full" class="blur" :src="url" alt="" />
        <img :src="url" :alt="item.name" decoding="async" @error="failed = true" />
      </template>
      <video v-else-if="item.kind === '视频'" :src="url" :controls="full" :muted="!full" playsinline preload="metadata"
        @loadedmetadata="metadata" @error="failed = true" @mouseenter="play" @mouseleave="pause" />
      <template v-else>
        <icon-wave-sine v-if="!full" :size="46" stroke="1.5" />
        <audio :class="{ sound: !full }" :controls="full" :src="url" preload="metadata" @loadedmetadata="metadata" @error="failed = true" />
      </template>
      <span v-if="!full && duration" class="duration">{{ duration }}</span>
    </template>
  </div>
</template>
<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, watch } from "vue";
import { IconWaveSine } from "@tabler/icons-vue";
import { getMediaMimeType } from "@toonflow/node-shared/mediaTypes";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import { globalUrl, type Item } from "./catalog";

const props = defineProps<{ item: Item; full?: boolean }>();
const host = ref<HTMLElement>(), visible = ref(false), url = ref(""), duration = ref(""), failed = ref(false);
let observer: IntersectionObserver | undefined;
onMounted(() => {
  if (props.full || props.item.kind === "文件夹") return;
  observer = new IntersectionObserver(entries => { visible.value = !!entries[0]?.isIntersecting; }, { rootMargin: "80px" });
  observer.observe(host.value!);
});
onBeforeUnmount(() => observer?.disconnect());
watch([() => props.item, visible], async ([item, inView], _, cleanup) => {
  url.value = duration.value = "";
  failed.value = false;
  if (item.kind === "文件夹" || (!props.full && !inView)) return;
  if (!item.directory) { url.value = globalUrl(item.path); return; }
  const handle = useWorkspaceFiles(item.directory).acquireUrl(item.path, getMediaMimeType({ name: item.path, type: "" }));
  let alive = true;
  cleanup(() => { alive = false; handle.release(); });
  try {
    const src = await handle.url;
    if (alive) url.value = src;
  } catch { if (alive) failed.value = true; }
}, { immediate: true });
function metadata(event: Event) {
  const seconds = (event.target as HTMLMediaElement).duration;
  if (Number.isFinite(seconds)) duration.value = seconds.toFixed(1) + "s";
}
function play(event: Event) { if (!props.full) void (event.target as HTMLVideoElement).play().catch(() => {}); }
function pause(event: Event) { if (!props.full) (event.target as HTMLVideoElement).pause(); }
</script>
<style scoped lang="scss">
.preview {
  position: relative; display: grid; place-items: center; background: #232323; overflow: hidden; width: 100%; height: 100%; color: #aaa; border-radius: inherit;
  img,video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  audio { max-width: 90%; }
  .sound { display: none; }
  &.full { border-radius: 0; background: #080808;
    img,video { object-fit: contain; }
    .blur { object-fit: cover; filter: blur(32px) brightness(.45); transform: scale(1.18); }
  }
  .duration { position: absolute; bottom: 8px; left: 8px; padding: 2px 4px; background: #0008; border-radius: 6px; font-size: 11px; color: white; }
  .unavailable { font-size: 12px; }
  .folder { position: relative; width: min(50px,76%); aspect-ratio: 1.36; margin-top: 4px; background: linear-gradient(#dfdfdf,#999); border-radius: 12%; box-shadow: inset 0 1px 1px #fffb, 0 3px 7px #0002; isolation: isolate;
    &::before { content: ""; position: absolute; inset: -15% 0 76%; background: #999; clip-path: polygon(0 0, 35% 0, 45% 30%, 100% 30%, 100% 100%, 0 100%); z-index: -1; border-radius: 4px; }
    &::after { content: ""; position: absolute; inset: 0; border-radius: inherit; background: linear-gradient(#eee, #aaa); }
  }
}
</style>

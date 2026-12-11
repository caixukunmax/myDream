<template>
  <div class="artifactImage">
    <img v-if="url" :src="url" :alt="reference.label" loading="lazy" draggable="false" @error="error = '图片无法显示'">
    <span v-else-if="error" role="status">{{ error }}</span>
    <span v-else>正在读取图片…</span>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from "vue";
import type { WorkspaceFiles } from "@toonflow/nodes-scaffold/runtime";
import type { MediaReference } from "./artifact";
const props = defineProps<{ reference: MediaReference; files: WorkspaceFiles }>();
const url = ref("");
const error = ref("");
watch([() => props.reference.path, () => props.reference.mimeType, () => props.files], async (_value, _previous, onCleanup) => {
  url.value = ""; error.value = "";
  let cancelled = false;
  let blobUrl = "";
  const shared = props.files.acquireUrl?.(props.reference.path, props.reference.mimeType);
  onCleanup(() => { cancelled = true; shared?.release(); if (blobUrl) URL.revokeObjectURL(blobUrl); });
  try {
    const value = shared ? await shared.url : URL.createObjectURL(new Blob([await props.files.read(props.reference.path)], { type: props.reference.mimeType }));
    if (!shared) blobUrl = value;
    if (cancelled) { if (blobUrl) URL.revokeObjectURL(blobUrl); return; }
    url.value = value;
  } catch (cause) { if (!cancelled) error.value = cause instanceof Error ? cause.message : "图片读取失败"; }
}, { immediate: true });
</script>

<style scoped lang="scss">
.artifactImage {
  display: flex; align-items: center; justify-content: center; width: 100%; min-height: 60px; height: 100%; background: #eef0f4; overflow: hidden; border-radius: 8px;
  img { display: block; width: 100%; height: 100%; object-fit: contain; }
  span { padding: 12px; font-size: 12px; color: #657080; overflow-wrap: anywhere; }
}
</style>

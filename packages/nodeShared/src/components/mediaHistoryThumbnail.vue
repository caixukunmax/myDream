<template>
  <span class="historyThumbnail"><img v-if="url && !failed" :src="url" alt="历史图片缩略图" @error="failed = true" /><icon-photo v-else :size="20" aria-hidden="true" /></span>
</template>

<script setup lang="ts">
import { ref, watch } from "vue";
import { IconPhoto } from "@tabler/icons-vue";
import { useNodeFiles } from "@toonflow/nodes-scaffold/workspaceFiles";
import type { NodeMediaValue } from "@toonflow/nodes-scaffold/values";

const props = defineProps<{ file: NodeMediaValue }>();
const failed = ref(false);
const url = useNodeFiles().useFileUrl(() => props.file, () => { failed.value = true; });
watch(() => props.file.url, () => { failed.value = false; });
</script>

<style scoped lang="scss">
.historyThumbnail { display: grid; place-items: center; flex-shrink: 0; width: 36px; height: 36px; overflow: hidden; border-radius: 6px; background: var(--el-fill-color); color: var(--el-text-color-placeholder); img { width: 100%; height: 100%; object-fit: cover; } }
</style>

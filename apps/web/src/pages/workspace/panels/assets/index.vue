<template>
  <section class="workspaceAssets" :class="{ fullscreen }" aria-label="桌面素材库">
    <header class="assetsHeading"><div><strong>全局素材库</strong><span>所有本地项目共用 · 插入到当前画布后使用</span></div><el-button text :icon="fullscreen ? IconMinimize : IconMaximize" :loading="fullscreenBusy" :aria-label="fullscreen ? '退出素材全屏' : '全屏显示素材'" @click="toggleFullscreen">{{ fullscreen ? '退出全屏' : '全屏' }}</el-button></header>
    <assetLibrary ref="library" :modelValue="active" expanded :directory="directory" />
  </section>
</template>

<script setup lang="ts">
import { IconMaximize, IconMinimize } from "@tabler/icons-vue";
import assetLibrary from "../canvas/components/assetLibrary.vue";
import usePanelFullscreen from "@/lib/usePanelFullscreen";
import { ref } from "vue";
const props = defineProps<{ active: boolean; directory: string }>();
const library = ref<InstanceType<typeof assetLibrary>>();
const { fullscreen, fullscreenBusy, toggleFullscreen } = usePanelFullscreen(() => props.active);
defineExpose({ get busy() { return library.value?.busy ?? false; } });
</script>

<style scoped lang="scss">
.workspaceAssets { position: absolute; inset: 12px; display: flex; flex-direction: column; min-height: 0; overflow: hidden; border: 1px solid var(--el-border-color-lighter); border-radius: 12px; background: var(--el-bg-color);
  &.fullscreen { position: fixed; inset: 0; z-index: 100; border: 0; border-radius: 0; }
  .assetsHeading { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 16px; border-bottom: 1px solid var(--el-border-color-lighter); div { display: flex; align-items: baseline; flex-wrap: wrap; gap: 12px; } strong { font-size: 14px; } span { color: var(--el-text-color-secondary); font-size: 12px; } }
  :deep(.assetBrowser) { flex: 1; min-height: 0; height: auto; }
}
</style>

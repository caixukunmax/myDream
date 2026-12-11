<template>
  <section class="materialsPanel" :class="{ fullscreen }" aria-label="资料页面">
    <nav class="materialsNavigation" aria-label="资料分类">
      <button type="button" :class="{ selected: selectedLibrary === 'prompts' }" :aria-pressed="selectedLibrary === 'prompts'" @click="selectedLibrary = 'prompts'"><icon-books :size="17" />提示词库</button>
      <button type="button" :class="{ selected: selectedLibrary === 'voices' }" :aria-pressed="selectedLibrary === 'voices'" @click="selectedLibrary = 'voices'"><icon-microphone :size="17" />声音库</button>
      <button type="button" :class="{ selected: selectedLibrary === 'lighting' }" :aria-pressed="selectedLibrary === 'lighting'" @click="selectedLibrary = 'lighting'"><icon-books :size="17" />用光手册</button>
      <button type="button" :class="{ selected: selectedLibrary === 'directors' }" :aria-pressed="selectedLibrary === 'directors'" @click="selectedLibrary = 'directors'"><icon-palette :size="17" />导演色卡</button>
      <button class="fullscreenButton" type="button" :aria-label="fullscreen ? '退出资料全屏' : '全屏显示资料'" :aria-pressed="fullscreen" :disabled="fullscreenBusy" @click="toggleFullscreen"><component :is="fullscreen ? IconMinimize : IconMaximize" :size="17" />{{ fullscreen ? '退出全屏' : '全屏' }}</button>
    </nav>
    <div class="materialsContent">
      <promptLibraryDrawer v-if="promptsLoaded" :modelValue="active && selectedLibrary === 'prompts'" embedded @update:modelValue="value => { if (!value) emit('close'); }" />
      <voiceLibraryDrawer v-if="voicesLoaded" :modelValue="active && selectedLibrary === 'voices'" embedded @update:modelValue="value => { if (!value) emit('close'); }" />
      <directorLibrary v-if="directorsLoaded" v-show="active && selectedLibrary === 'directors'" :active="active && selectedLibrary === 'directors'" />
      <section v-if="handbookLoaded" v-show="active && selectedLibrary === 'lighting'" class="handbookPanel" aria-label="电影与人像用光手册">
        <header class="handbookHeader">
          <h2>电影与人像用光手册</h2>
          <a href="/handbooks/lightingHandbook.pdf" target="_blank" rel="noopener noreferrer">打开 PDF</a>
        </header>
        <iframe class="handbookFrame" src="/handbooks/lightingHandbook.html" title="电影与人像用光手册图文版" sandbox="allow-scripts allow-downloads allow-modals" />
      </section>
    </div>
  </section>
</template>

<script setup lang="ts">
import { defineAsyncComponent, onScopeDispose, ref, watch } from "vue";
import { ElMessage } from "element-plus";
import { IconBooks, IconMaximize, IconMicrophone, IconMinimize, IconPalette } from "@tabler/icons-vue";
const props = defineProps<{ active: boolean }>();
const emit = defineEmits<{ close: [] }>();
const promptLibraryDrawer = defineAsyncComponent(() => import("@/components/promptLibraryDrawer.vue"));
const voiceLibraryDrawer = defineAsyncComponent(() => import("@/components/voiceLibraryDrawer.vue"));
const directorLibrary = defineAsyncComponent(() => import("./directorLibrary.vue"));
const selectedLibrary = ref<"prompts" | "voices" | "lighting" | "directors">("prompts");
const promptsLoaded = ref(false), voicesLoaded = ref(false);
const handbookLoaded = ref(false);
const directorsLoaded = ref(false);
const fullscreen = ref(false), fullscreenBusy = ref(false);
function syncFullscreen() {
  if (document.fullscreenElement !== document.documentElement) fullscreen.value = false;
}
async function exitFullscreen() {
  if (!fullscreen.value) return;
  try {
    if (document.fullscreenElement === document.documentElement) await document.exitFullscreen();
    fullscreen.value = false;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "退出全屏失败");
  }
}
async function toggleFullscreen() {
  if (fullscreenBusy.value) return;
  fullscreenBusy.value = true;
  try {
    if (fullscreen.value) await exitFullscreen();
    else {
      await document.documentElement.requestFullscreen();
      fullscreen.value = document.fullscreenElement === document.documentElement;
      if (!props.active) await exitFullscreen();
    }
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "无法进入全屏");
  } finally {
    fullscreenBusy.value = false;
  }
}
document.addEventListener("fullscreenchange", syncFullscreen);
onScopeDispose(() => {
  document.removeEventListener("fullscreenchange", syncFullscreen);
  void exitFullscreen();
});
watch([() => props.active, selectedLibrary], ([active, library]) => {
  if (!active) { void exitFullscreen(); return; }
  if (library === "prompts") promptsLoaded.value = true;
  else if (library === "voices") voicesLoaded.value = true;
  else if (library === "lighting") handbookLoaded.value = true;
  else directorsLoaded.value = true;
}, { immediate: true });
</script>

<style scoped lang="scss">
.materialsPanel {
  position: absolute; inset: 60px 16px 16px; display: flex; flex-direction: column; min-height: 0; overflow: hidden; border: 1px solid var(--el-border-color); border-radius: 14px; background: var(--el-bg-color); color: var(--el-text-color-primary);
  &.fullscreen { position: fixed; inset: 0; z-index: 100; border: 0; border-radius: 0; }
  .materialsNavigation { display: flex; flex-shrink: 0; gap: 4px; padding: 8px 12px; border-bottom: 1px solid var(--el-border-color-lighter);
    button { display: flex; align-items: center; gap: 7px; padding: 8px 14px; border: 0; border-radius: 7px; background: transparent; color: var(--el-text-color-secondary); cursor: pointer; font: inherit; font-size: 13px; &:hover { background: var(--el-fill-color-light); } &.selected { background: var(--el-color-primary-light-9); color: var(--el-color-primary); } &:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 1px; } }
    .fullscreenButton { margin-left: auto; flex-shrink: 0; &:disabled { cursor: wait; opacity: .6; } }
  }
  .materialsContent { flex: 1; min-height: 0; overflow: hidden; }
  .handbookPanel { display: flex; flex-direction: column; height: 100%; min-height: 0;
    .handbookHeader { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 16px; border-bottom: 1px solid var(--el-border-color-lighter);
      h2 { margin: 0; font-size: 15px; font-weight: 600; }
      a { color: var(--el-color-primary); font-size: 13px; text-decoration: none; &:hover { text-decoration: underline; } }
    }
    .handbookFrame { flex: 1; width: 100%; min-height: 0; border: 0; background: #fff; }
  }
}
</style>

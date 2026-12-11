<template>
  <header class="desktopProjectBar" :class="{ windowChrome }">
    <span class="brand">myDream</span>
    <button class="homeTab" :class="{ active: homeActive }" type="button" title="首页" aria-label="首页" :aria-current="homeActive ? 'page' : undefined" :disabled="busy" @click="goHome"><icon-home :size="17" /></button>
    <nav class="projectTabs" aria-label="已打开项目">
      <div v-for="item in workspaceStore.openedProjects" :key="item.directory" class="projectTab" :class="{ active: !homeActive && item.directory === workspaceStore.project?.directory }">
        <button class="projectSelect" type="button" :title="item.directory" :aria-current="!homeActive && item.directory === workspaceStore.project?.directory ? 'page' : undefined" :disabled="busy" @click="selectProject(item.directory)"><icon-vector :size="15" /><span>{{ item.name }}</span></button>
        <button class="closeTab" type="button" :aria-label="`关闭项目页签 ${item.name}`" :title="`关闭 ${item.name}`" :disabled="busy" @click="closeTab(item.directory)"><icon-x :size="13" /></button>
      </div>
    </nav>
    <button class="newTab" type="button" title="新建或打开项目" aria-label="新建或打开项目" :disabled="busy" @click="goHome"><icon-plus :size="18" /></button>
    <span v-if="busy" class="switchStatus" role="status">正在切换…</span>
    <div v-if="windowChrome" class="windowControls" aria-label="窗口控制">
      <button type="button" title="最小化" aria-label="最小化窗口" @click="windowAction('minimize')"><icon-minus :size="15" /></button>
      <button type="button" title="最大化 / 还原" aria-label="最大化或还原窗口" @click="windowAction('toggleMaximize')"><icon-square :size="13" /></button>
      <button class="closeWindow" type="button" title="关闭" aria-label="关闭窗口" @click="windowAction('close')"><icon-x :size="16" /></button>
    </div>
  </header>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ElMessage } from "element-plus";
import { useWorkspaceStore } from "@/stores/workspace";
import { actualPlatform } from "@/lib/platform";
import { IconMinus, IconSquare } from "@tabler/icons-vue";
type WindowAction = "minimize" | "toggleMaximize" | "close";
const hostWindow = window as Window & { myDreamWindowChrome?: boolean; __electrobunSendToHost?: (message: { type: "desktopWindow"; action: WindowAction }) => void };
const windowChrome = actualPlatform.isDesktop && actualPlatform.isWindows && hostWindow.myDreamWindowChrome === true;
function windowAction(action: WindowAction) { hostWindow.__electrobunSendToHost?.({ type: "desktopWindow", action }); }
const workspaceStore = useWorkspaceStore();
const route = useRoute(), router = useRouter();
const navigating = ref(false);
const busy = computed(() => navigating.value || workspaceStore.projectOpening || workspaceStore.projectLoadingVisible);
const homeActive = computed(() => route.path !== "/workspace");
async function perform(action: () => Promise<void>) {
  if (busy.value) return;
  navigating.value = true;
  try { await action(); }
  catch (error) { ElMessage.error(error instanceof Error ? error.message : "项目切换失败"); }
  finally { navigating.value = false; }
}
function goHome() { return perform(async () => { await router.push("/home"); }); }
function selectProject(directory: string) {
  return perform(async () => { await workspaceStore.openProject(directory); await router.push("/workspace"); });
}
function closeTab(directory: string) {
  return perform(async () => {
    if (route.path !== "/workspace" || workspaceStore.project?.directory !== directory) { workspaceStore.closeProjectTab(directory); return; }
    const tabs = workspaceStore.openedProjects;
    const index = tabs.findIndex(item => item.directory === directory);
    const next = tabs[index + 1] ?? tabs[index - 1];
    if (next) { await workspaceStore.openProject(next.directory); workspaceStore.closeProjectTab(directory); }
    else if (!await router.push("/home")) workspaceStore.closeProject();
  });
}
</script>

<style scoped lang="scss">
.desktopProjectBar { display: flex; align-items: center; gap: 4px; height: 40px; min-height: 40px; box-sizing: border-box; padding: 0 8px; background: var(--el-bg-color); border-bottom: 1px solid var(--el-border-color-lighter); color: var(--el-text-color-regular); user-select: none;
  button { display: inline-flex; align-items: center; justify-content: center; color: inherit; background: transparent; border: 0; font: inherit; cursor: pointer; &:hover { background: var(--el-fill-color); } &:disabled { opacity: .5; cursor: wait; } &:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: -2px; } }
  .brand { font-size: 12px; font-weight: 650; padding-inline: 4px 8px; flex-shrink: 0; }
  .homeTab, .newTab { width: 28px; height: 28px; flex-shrink: 0; border-radius: 6px; &.active { background: var(--el-fill-color); color: var(--el-text-color-primary); } }
  .homeTab { margin-inline-end: 6px; }
  .projectTabs { display: flex; gap: 4px; min-width: 0; overflow-x: auto; scrollbar-width: thin; .projectTab { display: flex; align-items: center; flex-shrink: 0; border-radius: 6px; overflow: hidden; &.active { background: var(--el-fill-color); color: var(--el-text-color-primary); } .projectSelect { gap: 6px; height: 28px; padding: 0 8px; max-width: 200px; font-size: 12px; span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; } } .closeTab { width: 20px; height: 22px; margin-inline-end: 3px; border-radius: 4px; } } }
  .switchStatus { margin-inline-start: auto; flex-shrink: 0; color: var(--el-text-color-secondary); font-size: 11px; }
  &.windowChrome { padding-inline-end: 0; -webkit-app-region: drag; app-region: drag; --electrobun-app-region: drag;
    button, .projectTabs { -webkit-app-region: no-drag; app-region: no-drag; --electrobun-app-region: no-drag; }
    .windowControls { display: flex; align-self: stretch; flex-shrink: 0; margin-inline-start: auto; padding-inline-start: 24px;
      button { width: 44px; border-radius: 0; }
      .closeWindow:hover { color: #fff; background: #c42b1c; }
    }
  }
}
</style>

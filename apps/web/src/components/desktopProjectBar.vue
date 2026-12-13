<template>
  <header class="desktopProjectBar" :class="{ windowChrome }">
    <span class="brand">myDream</span>
    <button class="homeTab" :class="{ active: homeActive }" type="button" title="首页" aria-label="首页" :aria-current="homeActive ? 'page' : undefined" :disabled="busy" @click="goHome">
      <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" aria-hidden="true">
        <path d="M2.5 9.5q0-1.7 1.3-2.9l4-3.5a3.3 3.3 0 0 1 4.4 0l4 3.5q1.3 1.2 1.3 2.9v5a3 3 0 0 1-3 3h-9a3 3 0 0 1-3-3zM6.5 14h7" />
      </svg>
    </button>
    <span class="tabDivider" aria-hidden="true" />
    <nav class="projectTabs" aria-label="已打开项目">
      <div v-for="item in workspaceStore.openedProjects" :key="item.directory" class="projectTab" :class="{ active: !homeActive && item.directory === workspaceStore.project?.directory }" @contextmenu.prevent.stop="openMenu($event, item)">
        <button class="projectSelect" type="button" :title="item.directory" :aria-current="!homeActive && item.directory === workspaceStore.project?.directory ? 'page' : undefined" :disabled="busy" @click="selectProject(item.directory)"><icon-share :size="15" :stroke="1.6" /><span>{{ item.name }}</span></button>
        <button class="closeTab" type="button" :aria-label="`关闭项目页签 ${item.name}`" :title="`关闭 ${item.name}`" :disabled="busy" @click="closeTab(item.directory)"><icon-x :size="13" /></button>
      </div>
    </nav>
    <el-dropdown ref="menu" class="projectMenuAnchor" virtualTriggering :virtualRef="menuAnchor" trigger="contextmenu" placement="bottom-start" :popperOptions="{ modifiers: [{ name: 'offset', options: { offset: [0, 2] } }] }" :showArrow="false" popperClass="projectTabMenu" @command="projectCommand">
      <template #dropdown>
        <el-dropdown-menu>
          <el-dropdown-item command="rename" :disabled="busy">重命名</el-dropdown-item>
          <el-dropdown-item command="copy" :disabled="busy">创建副本</el-dropdown-item>
          <el-dropdown-item command="refresh" :disabled="busy">刷新项目</el-dropdown-item>
          <el-dropdown-item command="openFolder" :disabled="busy || actualPlatform.isRemoteConnection || actualPlatform.isMobile">打开文件夹</el-dropdown-item>
          <el-dropdown-item command="close" :disabled="busy" divided>关闭项目</el-dropdown-item>
        </el-dropdown-menu>
      </template>
    </el-dropdown>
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
import { computed, nextTick, ref, shallowRef } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ElMessage, ElDropdown, ElDropdownMenu, ElDropdownItem, type DropdownInstance } from "element-plus";
import { useWorkspaceStore, type Project } from "@/stores/workspace";
import { copyProject, renameProject } from "@/lib/projectActions";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import axios from "axios";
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
  catch (error) { ElMessage.error(axios.isAxiosError<{ message?: string }>(error) ? error.response?.data?.message || error.message : error instanceof Error ? error.message : "项目操作失败"); }
  finally { navigating.value = false; }
}
function goHome() { return perform(async () => { await router.push("/home"); }); }
function selectProject(directory: string) {
  return perform(async () => {
    if (homeActive.value || workspaceStore.project?.directory !== directory) await workspaceStore.openProject(directory);
    if (homeActive.value) await router.push("/workspace");
  });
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
const menu = ref<DropdownInstance>();
const menuAnchor = shallowRef({ getBoundingClientRect: () => new DOMRect() });
const menuDirectory = ref("");
async function openMenu(event: MouseEvent, project: Project) {
  if (busy.value) return;
  menu.value?.handleClose();
  menuDirectory.value = project.directory;
  const tab = (event.currentTarget as HTMLElement).getBoundingClientRect();
  const point = event.clientX || event.clientY ? new DOMRect(event.clientX, event.clientY) : new DOMRect(tab.left, tab.bottom);
  menuAnchor.value = { getBoundingClientRect: () => point };
  await nextTick();
  menu.value?.handleOpen();
}
function projectCommand(command: string) {
  const project = workspaceStore.openedProjects.find(item => item.directory === menuDirectory.value);
  if (!project || busy.value) return;
  if (command === "close") return closeTab(project.directory);
  return perform(async () => {
    if (command === "rename") {
      await renameProject(project);
    } else if (command === "openFolder") {
      await useWorkspaceFiles(project.directory).reveal("", true);
    } else if (command === "refresh") {
      await workspaceStore.openProject(project.directory, project.directory, undefined, true);
      await router.push("/workspace");
    } else if (command === "copy") {
      const { directory } = await copyProject(project);
      await workspaceStore.openProject(directory);
      await router.push("/workspace");
    }
  });
}
</script>

<style scoped lang="scss">
.desktopProjectBar { display: flex; align-items: center; gap: 4px; flex: 0 0 var(--barHeight); box-sizing: border-box; padding: 0 8px; background: var(--shellSurface); border-bottom: 1px solid var(--shellLine); color: var(--railText); user-select: none;
  button { display: inline-flex; align-items: center; justify-content: center; color: inherit; background: transparent; border: 0; font: inherit; cursor: pointer; &:hover { background: var(--el-fill-color); } &:disabled { opacity: .5; cursor: wait; } &:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: -2px; } }
  .brand { color: var(--el-text-color-primary); font-size: 12px; font-weight: 650; padding-inline: 4px 8px; flex-shrink: 0; }
  .homeTab, .newTab { width: 28px; height: 28px; flex-shrink: 0; border-radius: 6px; &.active { background: var(--el-fill-color); color: var(--el-text-color-primary); } }
  .homeTab { width: 32px; height: 32px; border-radius: 9px; color: var(--el-text-color-primary);
    &.active { background: var(--tabActive); }
  }
  .newTab { color: var(--el-text-color-secondary); &:hover { color: var(--el-text-color-primary); } }
  .tabDivider { flex: 0 0 1px; height: 14px; margin-inline: 10px; background: var(--shellLine); }
  .projectMenuAnchor { position: absolute; }
  .projectTabs { display: flex; gap: 4px; min-width: 0; overflow-x: auto; scrollbar-width: thin;
    .projectTab { width: clamp(126px, 17vw, 240px); min-width: min(112px, 26vw); display: flex; align-items: center; border-radius: 8px; overflow: hidden;
      &:hover { background: var(--tabHover); }
      &.active { background: var(--tabActive); color: var(--el-text-color-primary); }
      .projectSelect { flex: 1; min-width: 0; justify-content: flex-start; gap: 6px; height: 32px; padding: 0 8px; font-size: 12px; background: transparent;
        svg { flex: none; }
        span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
      }
      .closeTab { flex: 0 0 22px; height: 22px; margin-inline-end: 4px; border-radius: 5px; }
      @media (hover: hover) { &:not(.active, :hover, :focus-within) .closeTab { opacity: 0; } }
    }
  }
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

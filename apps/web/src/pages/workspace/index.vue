<template>
  <main class="workspacePage" data-canvas-layout="desktop" :inert="workspaceStore.projectLoadingVisible || workspaceStore.projectOpening">
    <header class="workspaceHeader">
      <span v-if="appProduct.localOnly" class="workspaceBrand"><dreamMark /></span>
      <button v-if="appProduct.localOnly" class="projectName projectDocument" type="button" :title="'打开项目文档 · ' + workspaceStore.project?.directory" aria-label="打开项目文档" @click="openProjectDocument">
        <span>{{ workspaceStore.project?.name }}</span><icon-file-text :size="16" aria-hidden="true" />
      </button>
      <span v-else class="projectName" :title="workspaceStore.project?.directory">{{ workspaceStore.project?.name }}</span>
      <canvasTabs v-if="activePanel === 'canvas'" :canvases="canvasPanelRef?.openedCanvases ?? []" :activeId="canvasPanelRef?.canvasId ?? ''" :disabled="!canvasPanelRef?.canvasListReady" :busy="canvasActionBusy" :listCanvases="listCanvases" @select="selectCanvas" @close="closeCanvas" @rename="renameCanvas" @copy="copyCanvas" @remove="removeCanvas" @add="addCanvas" />
      <template v-else>
        <button v-if="appProduct.localOnly" class="backToCanvas" type="button" @click="switchPanel('canvas')">
          <icon-arrow-left :size="15" aria-hidden="true" />返回画布
        </button>
        <span class="panelTitle">{{ panelTitles[activePanel] }}</span>
      </template>
      <localUserMenu v-if="appProduct.localOnly" class="workspaceProfile" variant="workspace" compact @editingChange="profileEditing = $event" @openSettings="settingsVisible = true" @openAbout="settingsDialog?.openPanel('about')" />
    </header>
    <div ref="workspaceOverlayTarget" class="workspaceBody">
      <aside class="toolRail" aria-label="工作区工具栏">
        <button v-for="item in railItems" :key="item.id" class="railButton" :class="{ active: railActive(item.id) }" type="button" :title="item.label" :aria-label="item.label" :aria-pressed="railActive(item.id)" @click="openRail(item.id)"><component :is="item.icon" :size="20" stroke="1.5" /><span>{{ item.label }}</span></button>
        <hr />
        <button class="railButton" :class="{ active: selectedTool === 'move' }" type="button" title="移动工具" aria-label="移动工具" :disabled="activePanel !== 'canvas'" @click="selectedTool = 'move'"><icon-pointer :size="20" /><span>移动</span></button>
        <button class="railButton" :class="{ active: selectedTool === 'hand' }" type="button" title="抓手工具" aria-label="抓手工具" :disabled="activePanel !== 'canvas'" @click="selectedTool = 'hand'"><icon-hand-stop :size="20" /><span>抓手</span></button>
        <button class="railButton" type="button" title="搜索节点" aria-label="搜索节点" :disabled="!canvasPanelRef?.canvasId" @click="searchNodes"><icon-search :size="20" /><span>搜索</span></button>
        <workspaceMenu class="railFooter" @openSettings="settingsVisible = true" />
      </aside>
      <div class="workspaceStage" :class="{ canvasStage: activePanel === 'canvas' }">
        <canvasPanel :key="workspaceStore.project?.directory" v-model:selectedTool="selectedTool" ref="canvasPanelRef" class="canvasPanel" :class="{ backgroundPanel: activePanel !== 'canvas' }" :inert="activePanel !== 'canvas'" :aria-hidden="activePanel !== 'canvas'" :active="activePanel === 'canvas'" :settingsVisible="workspaceDialogOpen" />
        <keep-alive :key="workspaceStore.project?.directory" :max="1"><documentPanel v-if="activePanel === 'document'" :key="workspaceStore.project?.directory" :ref="setDocumentPanel" :readNode="readDocumentNode" :readNodes="readDocumentNodes" :focusNode="focusDocumentNode" :mountNode="mountDocumentNode" :resolveNodeFile="resolveDocumentNodeFile" :observeNode="observeDocumentNode" :flushNodes="flushDocumentNodes" :fileAction="performFileAction" :saveNode="saveDocumentNode" /></keep-alive>
        <materialsPanel v-if="materialsLoaded" v-show="activePanel === 'materials'" :active="activePanel === 'materials'" @close="switchPanel('canvas')" />
        <assetsPanel v-if="assetsLoaded" v-show="activePanel === 'assets'" ref="assetsPanelRef" :active="activePanel === 'assets'" :directory="workspaceStore.project?.directory ?? ''" />
        <tasksPanel v-if="tasksLoaded" v-show="activePanel === 'tasks'" :active="activePanel === 'tasks'" :directory="workspaceStore.project?.directory ?? ''" @locate="locateTaskNode" />
      </div>
      <plazaPanel :insert="insertPlazaFile" :canvasId="canvasPanelRef?.canvasReady ? canvasPanelRef.canvasId : ''" v-if="railPanel === 'plaza' && activePanel === 'canvas'" @close="railPanel = undefined" />
      <assetShelf v-else-if="railPanel === 'shelf' && activePanel === 'canvas' && workspaceStore.project" ref="shelfRef"
        :key="workspaceStore.project.directory" :directory="workspaceStore.project.directory" :canvasId="canvasPanelRef?.canvasReady ? canvasPanelRef.canvasId : ''"
        :insert="insertShelfFiles" :readUploads="readUploads" @close="railPanel = undefined" @locate="locateTaskNode" />
      <section v-else-if="railPanel && activePanel === 'canvas'" class="railPanel" :aria-label="railPanel === 'nodes' ? '节点列表' : '添加节点'">
        <header>
          <strong>{{ railPanel === 'nodes' ? '节点列表' : '添加节点' }}</strong>
          <el-button v-if="appProduct.localOnly" text :icon="railPanel === 'nodes' ? IconPlus : IconListDetails" :title="railPanel === 'nodes' ? '添加节点' : '返回节点列表'" :aria-label="railPanel === 'nodes' ? '添加节点' : '返回节点列表'" @click="openRail(railPanel === 'nodes' ? 'add' : 'nodes')" />
          <el-button text :icon="IconX" aria-label="关闭侧栏面板" @click="railPanel = undefined" />
        </header>
        <el-input v-model="railQuery" clearable :placeholder="railPanel === 'nodes' ? '搜索当前画布节点' : '搜索节点类型'" :aria-label="railPanel === 'nodes' ? '搜索当前画布节点' : '搜索节点类型'" :prefixIcon="IconSearch" />
        <el-scrollbar class="railItems">
          <template v-if="railPanel === 'nodes'"><button v-for="node in filteredNodes" :key="node.id" class="nodeEntry" :class="{ selected: node.selected }" type="button" @click="canvasPanelRef?.focusNode(node.id)"><icon-vector :size="16" /><span>{{ node.label }}</span></button><p v-if="!filteredNodes.length" class="panelHint">当前没有符合条件的节点</p></template>
          <template v-else><button v-for="node in filteredNodeTypes" :key="node.type" class="nodeEntry" type="button" @click="addNodeType(node.type)"><icon-plus :size="16" /><span>{{ node.label }}</span></button><p v-if="!filteredNodeTypes.length" class="panelHint">没有符合条件的节点类型</p></template>
        </el-scrollbar>
      </section>
    </div>
    <settings ref="settingsDialog" v-model="settingsVisible" />
    <promptLibraryDrawer v-if="promptLibraryLoaded" v-model="promptLibraryVisible" :request="promptLibraryRequest" />
    <modelInstallDialog ref="modelInstaller" />
  </main>
</template>

<script setup lang="ts">
import { translate } from "@toonflow/i18n/vue";
import { appProduct } from "@toonflow/server/product";
import dreamMark from "@/components/dreamMark.vue";
import { computed, defineAsyncComponent, nextTick, onMounted, onScopeDispose, provide, ref, shallowRef, watch, type ComponentPublicInstance } from "vue";
import { onBeforeRouteLeave } from "vue-router";
import axios from "axios";
import { IconVector, IconFileText, IconBooks, IconListDetails, IconPlus, IconFolders, IconFolderOpen, IconSearch, IconX, IconStack2, IconTriangleSquareCircle } from "@tabler/icons-vue";
import type { PromptLibraryController, PromptLibraryRequest } from "@toonflow/node-shared/promptLibrary";
import { getClipboardFiles } from "@/lib/clipboard";
import { usePromptLibraryStore } from "@/stores/promptLibrary";
import { ElMessage, ElMessageBox } from "element-plus";
import settings from "@/components/settings/index.vue";
import modelInstallDialog from "@/components/settings/panels/pluginMarket/modelInstallDialog.vue";
import modelLoginGuide from "@/components/modelLoginGuide.vue";
import { multiTenantEnabled, toonflowAccountToken, settingsStorage, saveSettings } from "@/stores/settings";

import { useWorkspaceStore } from "@/stores/workspace";
import { registerWorkspaceControl, waitForControlValue } from "@/lib/mcpControl";
import anonymousData from "@/lib/anonymousData";
import { useProviderBalances } from "@/lib/providerBilling";
import canvasPanel from "./panels/canvas/canvasHost.vue";
import type { DocumentNodeOptions } from "./panels/canvas/canvasFiles";
import workspaceMenu from "./components/workspaceMenu.vue";
import localUserMenu from "@/components/localUserMenu.vue";
import type { CanvasPointerTool } from "./components/canvasToolButtons.vue";
import canvasTabs from "./components/canvasTabs.vue";

const workspaceStore = useWorkspaceStore();
provide("getPromptClipboardFiles", getClipboardFiles);
const initialSession = workspaceStore.getProjectSession(workspaceStore.project?.directory ?? "");
const assetsPanel = defineAsyncComponent(() => import("./panels/assets/index.vue"));
const plazaPanel = defineAsyncComponent(() => import("./panels/plaza/index.vue"));
if (appProduct.localOnly) provide("plazaPicker", defineAsyncComponent(() => import("./panels/plaza/mediaPanel.vue")));
const assetShelf = defineAsyncComponent(() => import("./panels/assetShelf/index.vue"));
const shelfRef = ref<InstanceType<typeof assetShelf>>();
const tasksPanel = defineAsyncComponent(() => import("./panels/tasks/index.vue"));
const documentPanel = defineAsyncComponent(() => import("./panels/document/index.vue"));
const materialsPanel = defineAsyncComponent(() => import("./panels/materials/index.vue"));
const materialsLoaded = ref(initialSession?.panel === "materials");
const assetsLoaded = ref(initialSession?.panel === "assets"), tasksLoaded = ref(initialSession?.panel === "tasks");
const assetsPanelRef = ref<InstanceType<typeof assetsPanel>>();
const panelTitles = { canvas: "画布", document: "项目文档", materials: "创作资料", assets: "全局素材库", tasks: "项目任务" };
const promptLibraryDrawer = defineAsyncComponent(() => import("@/components/promptLibraryDrawer.vue"));
const promptLibraryVisible = ref(false), promptLibraryLoaded = ref(false);
const promptLibraryRequest = shallowRef<PromptLibraryRequest>();
function openPromptLibrary(request?: PromptLibraryRequest) {
  if (!request) { void switchPanel("materials"); return; }
  promptLibraryRequest.value = request;
  promptLibraryLoaded.value = true;
  promptLibraryVisible.value = true;
}
const workspaceOverlayTarget = ref<HTMLElement>();
provide("workspaceOverlayTarget", workspaceOverlayTarget);
const promptLibrary = usePromptLibraryStore();
provide<PromptLibraryController>("promptLibrary", { open: openPromptLibrary, async save(request) {
  await promptLibrary.save({ id: crypto.randomUUID(), title: request.title, prompt: request.text, kind: request.kind, category: "我的提示词", tags: [] });
} });

const activePanel = ref<"canvas" | "document" | "materials" | "assets" | "tasks">(initialSession?.panel ?? "canvas");
const canvasActionBusy = ref(false);
const railPanel = ref<"nodes" | "add" | "plaza" | "shelf">();
const railQuery = ref("");
const railItems = [
  ...(!appProduct.localOnly ? [{ id: "canvas", label: "画布", icon: IconVector }] : []),
  { id: "nodes", label: "节点列表", icon: IconStack2 },
  ...(appProduct.localOnly
    ? [{ id: "plaza", label: "素材广场", icon: IconTriangleSquareCircle }, { id: "shelf", label: "资产库", icon: IconFolderOpen }]
    : [{ id: "add", label: "添加节点", icon: IconPlus }]),
  { id: "assets", label: "素材库", icon: IconFolders },
  ...(!appProduct.localOnly ? [{ id: "document", label: "文档", icon: IconFileText }] : []),
  { id: "materials", label: "资料", icon: IconBooks },
];
const selectedTool = ref<CanvasPointerTool>("move");
const sideButtonEvents = ["mousedown", "mouseup", "auxclick"] as const;
// 鼠标侧键会直接触发原生历史导航，需在 DOM 事件阶段拦截，避免生成中的工作区被误关闭。
function preventSideButtonNavigation(event: MouseEvent) {
  if (event.button === 3 || event.button === 4) event.preventDefault();
}
onMounted(() => {
  if (!appProduct.localOnly) anonymousData.track("workspace.canvas");
  for (const eventName of sideButtonEvents) window.addEventListener(eventName, preventSideButtonNavigation, true);
});
onScopeDispose(() => {
  for (const eventName of sideButtonEvents) window.removeEventListener(eventName, preventSideButtonNavigation, true);
});

provide("nodeSettingsStorage", {
  getItem: (key: string) => settingsStorage.getItem(key),
  async setItem(key: string, value: string) {
    if (key !== "textNodePromptPresets") throw new Error("不支持的节点设置");
    const parsed: unknown = JSON.parse(value);
    await saveSettings(current => ({ stores: { ...(current.stores as Record<string, unknown> | undefined), [key]: parsed } }));
  },
});
useProviderBalances();
const settingsVisible = ref(false);
const profileEditing = ref(false);
const settingsDialog = ref<InstanceType<typeof settings>>();
const modelInstaller = ref<InstanceType<typeof modelInstallDialog>>();
const workspaceDialogOpen = computed(() => settingsVisible.value || profileEditing.value || canvasActionBusy.value || workspaceStore.projectOpening || !!modelInstaller.value?.visible || promptLibraryVisible.value);
provide("openSettingsPanel", (id: string) => settingsDialog.value?.openPanel(id));
if (appProduct.localOnly) provide("openProjectTasks", async () => {
  if (await switchPanel("tasks")) settingsVisible.value = false;
});
provide("openModelInstaller", (id: string) => modelInstaller.value?.open(id));
provide("modelLoginGuide", computed(() => !appProduct.localOnly && !multiTenantEnabled.value && !toonflowAccountToken.value ? modelLoginGuide : undefined));
const canvasPanelRef = ref<InstanceType<typeof canvasPanel>>();
watch(() => canvasPanelRef.value?.canvasListReady ? { ...canvasPanelRef.value.getSession(), panel: activePanel.value } : undefined, session => {
  const directory = workspaceStore.project?.directory;
  if (directory && session) workspaceStore.rememberSession(directory, session);
}, { deep: true });
watch(() => canvasPanelRef.value?.canvasListReady, ready => {
  workspaceStore.projectLoading = !ready;
}, { immediate: true });
onScopeDispose(() => { workspaceStore.projectLoading = false; });
const documentPanelCache = shallowRef<{ directory: string; instance: InstanceType<typeof documentPanel> }>();
const documentPanelRef = computed(() => documentPanelCache.value?.directory === workspaceStore.project?.directory ? documentPanelCache.value?.instance : undefined);
watch(() => workspaceStore.project?.directory, () => {
  railPanel.value = undefined;
  promptLibraryVisible.value = false;
  promptLibraryRequest.value = undefined;
  if (activePanel.value === "materials") activePanel.value = "canvas";
  documentPanelCache.value?.instance.cancelSave();
  documentPanelCache.value = undefined;
}, { flush: "sync" });
function setDocumentPanel(value: Element | ComponentPublicInstance | null) {
  const directory = workspaceStore.project?.directory;
  // KeepAlive 失活会清空模板 ref，保留同一工作区实例以协调后台文档保存和文件操作。
  if (value && directory) documentPanelCache.value = { directory, instance: value as InstanceType<typeof documentPanel> };
}
provide("canvas", () => canvasPanelRef.value?.getCanvasContext());
provide("insertCanvasAsset", async (path: string) => {
  if (!canvasPanelRef.value?.canvasId) throw new Error("请先打开一张画布");
  if (!await switchPanel("canvas")) return;
  await nextTick();
  await canvasPanelRef.value?.insertCanvasAsset(path);
});
provide("mentionCanvas", () => canvasPanelRef.value?.mentionSource);
provide("activateCanvasPanel", () => switchPanel("canvas"));
provide("performWorkspaceFileAction", (directory: string, action: "copy" | "rename" | "move" | "delete", path: string, target?: string, entryType: "canvas" | "directory" = "canvas") =>
  documentPanelRef.value ? documentPanelRef.value.performFileAction(directory, action, path, target, entryType) : performFileAction(directory, action, path, target));

const controlLifetime = new AbortController();
onScopeDispose(() => {
  controlLifetime.abort(new Error("工作区已关闭"));
  // 离开守卫已完成保存，先释放文档观察者，避免画布卸载被当成节点删除。
  documentPanelRef.value?.cancelSave();
});
registerWorkspaceControl({
  getState: () => ({
    directory: workspaceStore.project?.directory ?? null,
    canvasId: canvasPanelRef.value?.canvasId || null,
    canvasIds: canvasPanelRef.value?.canvasIds ?? [],
    panel: activePanel.value,
    tools: canvasPanelRef.value?.canvasReady ? canvasPanelRef.value.getCanvasContext()?.tools ?? [] : [],
    document: documentPanelRef.value?.getDocument(false),
  }),
  flushSave,
  async call(request, signal) {
    const directory = workspaceStore.project?.directory;
    if (!directory) throw new Error("请先打开工作区");
    const callSignal = AbortSignal.any([signal, controlLifetime.signal]);
    const checkDirectory = () => {
      callSignal.throwIfAborted();
      if (directory !== workspaceStore.project?.directory) throw new Error("工作区已切换，本次调用已停止");
    };
    checkDirectory();
    if (request.name === "switchPanel") {
      if (request.args.panel !== "canvas" && request.args.panel !== "document" && request.args.panel !== "materials" && request.args.panel !== "assets" && request.args.panel !== "tasks") throw new Error("未知面板");
      if (!(await switchPanel(request.args.panel))) throw new Error("面板切换失败，请检查文档是否保存成功");
      if (request.args.panel === "document") await waitForControlValue(() => documentPanelRef.value?.ready ? documentPanelRef.value : undefined, callSignal);
      checkDirectory();
      return { panel: activePanel.value };
    }
    if (["getDocument", "openDocument", "writeDocument"].includes(request.name)) {
      if (!(await switchPanel("document"))) throw new Error("文档面板无法打开");
      const panel = await waitForControlValue(() => documentPanelRef.value?.ready ? documentPanelRef.value : undefined, callSignal);
      checkDirectory();
      if (request.name === "openDocument") await panel.openDocument(request.args, callSignal);
      if (request.name === "writeDocument") await panel.writeDocument(request.args, callSignal);
      checkDirectory();
      return panel.getDocument();
    }
    const context = request.canvasId ? await canvasPanelRef.value?.resolveCanvasContext(request.canvasId, callSignal) : await waitForControlValue(
      () => (canvasPanelRef.value?.canvasReady || (!canvasPanelRef.value?.canvasId && canvasPanelRef.value?.canvasListReady) ? canvasPanelRef.value.getCanvasContext() : undefined),
      callSignal
    );
    checkDirectory();
    if (!context) throw new Error("目标画布不可用");
    return context.call({ name: request.name, args: request.args }, callSignal);
  },
});

async function flushSave() {
  await documentPanelRef.value?.flushSave();
  await canvasPanelRef.value?.flushSave();
  const directory = workspaceStore.project?.directory;
  const session = canvasPanelRef.value?.getSession();
  if (directory && session) workspaceStore.rememberSession(directory, { ...session, panel: activePanel.value });
}

onScopeDispose(workspaceStore.registerBeforeProjectChange(async () => {
  if (shelfRef.value?.busy || canvasPanelRef.value?.saveBusy || canvasActionBusy.value || assetsPanelRef.value?.busy || canvasPanelRef.value?.processing) throw new Error("当前项目仍有节点处理或画布操作，请完成或停止后再切换项目");
  await flushSave();
}));
onBeforeRouteLeave(async () => {
  if (shelfRef.value?.busy || canvasPanelRef.value?.saveBusy || canvasActionBusy.value || assetsPanelRef.value?.busy || canvasPanelRef.value?.processing) {
    ElMessage.warning("当前项目仍有节点处理或画布操作，请完成或停止后再切换项目");
    return false;
  }
  try {
    await flushSave();
    return true;
  } catch (error) {
    const message = axios.isAxiosError<{ message?: string }>(error)
      ? error.response?.data?.message || error.message
      : error instanceof Error
      ? error.message
      : translate("项目保存失败");
    const leave = await ElMessageBox.confirm(`无法保存项目：${message}。文件或目录可能已被移动或删除。仍然退出将丢弃尚未保存的修改。`, "项目未保存", {
      type: "warning",
      confirmButtonText: "仍然退出",
      cancelButtonText: "留在项目",
      closeOnClickModal: false,
    }).then(
      () => true,
      () => false
    );
    if (leave) {
      documentPanelRef.value?.cancelSave();
      canvasPanelRef.value?.cancelSave();
    }
    return leave;
  }
});

async function switchPanel(value: string | number | boolean) {
  if (shelfRef.value?.busy) return false;
  if (value !== "canvas" && value !== "document" && value !== "materials" && value !== "assets" && value !== "tasks") return false;
  try {
    if (activePanel.value === "document") await documentPanelRef.value?.flushSave();
    const changed = activePanel.value !== value;
    promptLibraryVisible.value = false;
    if (value === "materials") materialsLoaded.value = true;
    if (value === "assets") assetsLoaded.value = true;
    if (value === "tasks") tasksLoaded.value = true;
    if (value !== "canvas") { railPanel.value = undefined; if (canvasPanelRef.value) canvasPanelRef.value.assetsVisible = false; }
    activePanel.value = value;
    await nextTick();
    if (changed && !appProduct.localOnly && (value === "canvas" || value === "document")) anonymousData.track(value === "canvas" ? "workspace.canvas" : "workspace.document");
    return true;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "文本保存失败");
    return false;
  }
}

function openProjectDocument() {
  if (shelfRef.value?.busy) { ElMessage.info("请等待资产操作完成后再打开文档"); return; }
  if (activePanel.value !== "document") void switchPanel("document");
}

function readDocumentNode(directory: string, canvasPath: string, nodeId: string) {
  if (!canvasPanelRef.value) throw new Error("画布尚未就绪");
  return canvasPanelRef.value.readDocumentNode(directory, canvasPath, nodeId);
}
async function locateTaskNode(canvasPath: string, nodeId: string) {
  try { await focusDocumentNode(workspaceStore.project?.directory ?? "", canvasPath, nodeId); }
  catch (cause) { ElMessage.error(cause instanceof Error ? cause.message : "无法定位任务节点"); }
}
const filteredNodes = computed(() => (canvasPanelRef.value?.getNodeItems() ?? []).filter(node => node.label.toLocaleLowerCase().includes(railQuery.value.trim().toLocaleLowerCase())));
const filteredNodeTypes = computed(() => (canvasPanelRef.value?.getAvailableNodes() ?? []).filter(node => node.label.toLocaleLowerCase().includes(railQuery.value.trim().toLocaleLowerCase())));
function railActive(id: string) {
  if (appProduct.localOnly && id === "nodes" && railPanel.value === "add") return true;
  return ["canvas", "assets", "tasks", "document", "materials"].includes(id) ? activePanel.value === id : activePanel.value === "canvas" && railPanel.value === id;
}
async function insertPlazaFile(file: File, canvasId: string) {
  const target = canvasPanelRef.value;
  if (activePanel.value !== "canvas" || railPanel.value !== "plaza" || !target || !await target.insertPlazaFile(file, canvasId)) {
    throw new Error("未能添加素材，请检查当前画布和文件类型");
  }
}
async function readUploads(directory: string, signal: AbortSignal) {
  if (!canvasPanelRef.value) throw new Error("画布未就绪");
  return [...(await canvasPanelRef.value.readDocumentCanvases(directory, { signal })).values()];
}
async function insertShelfFiles(files: File[], id: string, directory: string) {
  const target = canvasPanelRef.value;
  if (!target || railPanel.value !== "shelf" || workspaceStore.project?.directory !== directory || activePanel.value !== "canvas") throw new Error("当前项目已变化");
  return target.insertShelfFiles(files, id);
}
async function openRail(id: string) {
  if (id === "canvas" || id === "assets" || id === "tasks" || id === "document" || id === "materials") { await switchPanel(id); return; }
  if (!await switchPanel("canvas")) return;
  if (id === "plaza" || id === "shelf") {
    if (canvasPanelRef.value) canvasPanelRef.value.assetsVisible = false;
    railPanel.value = railPanel.value === id ? undefined : id;
    return;
  }
  if (!canvasPanelRef.value?.canvasId) { ElMessage.info("请先打开一张画布"); return; }
  if (id === "nodes" || id === "add") { canvasPanelRef.value.assetsVisible = false; railPanel.value = railPanel.value === id ? undefined : id; railQuery.value = ""; }
}
async function runCanvasAction(action: () => Promise<unknown>) {
  if (canvasActionBusy.value) return;
  canvasActionBusy.value = true;
  try { await action(); }
  catch (error) { ElMessage.error(axios.isAxiosError<{ message?: string }>(error) ? error.response?.data?.message || error.message : error instanceof Error ? error.message : "画布操作失败"); }
  finally { canvasActionBusy.value = false; }
}
function listCanvases() { return canvasPanelRef.value?.getCanvases() ?? Promise.resolve([]); }
function selectCanvas(id: string) { if (canvasPanelRef.value?.canvasId === id) return; return runCanvasAction(async () => { await canvasPanelRef.value?.flushSave(); await canvasPanelRef.value?.activateCanvas(id); }); }
function closeCanvas(id: string) { return runCanvasAction(async () => { await canvasPanelRef.value?.closeCanvas(id); }); }
function addCanvas() {
  return runCanvasAction(async () => {
    const result = await ElMessageBox.prompt("请输入画布名称", "新增画布", { inputValue: "新画布", inputValidator: value => !!value?.trim() || "名称不能为空", confirmButtonText: "创建", cancelButtonText: "取消" }).catch(() => null);
    if (result) await canvasPanelRef.value?.addCanvas(result.value.trim());
  });
}
function renameCanvas(id: string) {
  return runCanvasAction(async () => {
    const result = await ElMessageBox.prompt("请输入画布名称", "重命名画布", { inputValue: id.split("/").at(-1)?.replace(/\.json$/i, ""), inputValidator: value => !!value?.trim() || "名称不能为空", confirmButtonText: "保存", cancelButtonText: "取消" }).catch(() => null);
    if (result) await canvasPanelRef.value?.renameCanvas(id, result.value.trim());
  });
}
function copyCanvas(id: string) {
  return runCanvasAction(async () => {
    const directory = workspaceStore.project?.directory;
    if (!directory || !canvasPanelRef.value) throw new Error("画布尚未就绪");
    const name = id.split("/").at(-1)!.replace(/\.json$/i, "");
    const result = await ElMessageBox.prompt("请输入副本名称", "复制画布", { inputValue: `${name} 副本`, inputValidator: value => !!value?.trim() && !/[<>:"/\\|?*\x00-\x1f]/.test(value) && !/[. ]$/.test(value) || "请输入有效的画布名称", confirmButtonText: "复制", cancelButtonText: "取消" }).catch(() => null);
    if (!result) return;
    const target = id.slice(0, id.lastIndexOf("/") + 1) + result.value.trim() + ".json";
    if (target === id) throw new Error("副本名称不能与原画布相同");
    await canvasPanelRef.value.performFileAction(directory, "copy", id, target);
    await canvasPanelRef.value.activateCanvas(target);
  });
}
function removeCanvas(id: string) { return runCanvasAction(async () => { await canvasPanelRef.value?.removeCanvas(id); }); }
async function addNodeType(type: string) {
  try { await canvasPanelRef.value?.addNodeType(type); railPanel.value = undefined; }
  catch (error) { ElMessage.error(error instanceof Error ? error.message : "添加节点失败"); }
}
async function searchNodes() { if (await switchPanel("canvas")) { railPanel.value = undefined; canvasPanelRef.value?.openNodeSearch(); } }

function readDocumentNodes(directory: string, options?: DocumentNodeOptions) {
  if (!canvasPanelRef.value) throw new Error("画布尚未就绪");
  return canvasPanelRef.value.readDocumentNodes(directory, options);
}

async function focusDocumentNode(directory: string, canvasPath: string, nodeId: string) {
  if (!directory || workspaceStore.project?.directory !== directory) throw new Error("工作目录已切换，请重新选择节点");
  if (!await switchPanel("canvas")) throw new Error("画布面板无法打开");
  if (!canvasPanelRef.value) throw new Error("画布尚未就绪");
  await canvasPanelRef.value.focusDocumentNode(directory, canvasPath, nodeId);
}

function mountDocumentNode(directory: string, canvasPath: string, nodeId: string, target: HTMLElement) {
  if (!canvasPanelRef.value) throw new Error("画布尚未就绪");
  return canvasPanelRef.value.mountDocumentNode(directory, canvasPath, nodeId, target);
}

function resolveDocumentNodeFile(directory: string, path: string) {
  if (!canvasPanelRef.value) throw new Error("画布尚未就绪");
  return canvasPanelRef.value.resolveDocumentNodeFile(directory, path);
}

function observeDocumentNode(directory: string, canvasPath: string, nodeId: string, onState: (state: { dirty: boolean; error: string; deleted: boolean }) => void) {
  if (!canvasPanelRef.value) throw new Error("画布尚未就绪");
  return canvasPanelRef.value.observeDocumentNode(directory, canvasPath, nodeId, onState);
}

async function flushDocumentNodes() {
  if (!canvasPanelRef.value) throw new Error("画布尚未就绪");
  await canvasPanelRef.value.flushSave();
}

function performFileAction(directory: string, action: "copy" | "rename" | "move" | "delete", path: string, target?: string, nodeId?: string) {
  if (!canvasPanelRef.value) throw new Error("画布尚未就绪");
  return canvasPanelRef.value.performFileAction(directory, action, path, target, nodeId);
}

function saveDocumentNode(directory: string, canvasPath: string, nodeId: string, handleId: string, text: string, expectedText?: string) {
  if (!canvasPanelRef.value) throw new Error("画布尚未就绪");
  return canvasPanelRef.value.saveDocumentNode(directory, canvasPath, nodeId, handleId, text, expectedText);
}
</script>

<style scoped lang="scss">
.workspacePage { display: flex; flex-direction: column; position: relative; width: 100%; height: 100dvh; color: var(--el-text-color-primary); overflow: hidden;
  --railWidth: 56px;
  background: var(--shellSurface, var(--el-bg-color));
  .workspaceHeader { display: flex; align-items: center; gap: 8px; flex: 0 0 var(--barHeight, 40px); box-sizing: border-box; padding-inline: 0 8px; z-index: 10;
    .workspaceBrand { flex: 0 0 var(--railWidth); display: grid; place-items: center; margin-inline-end: 8px; }
    .projectName:first-child { margin-inline-start: calc(var(--railWidth) + 8px); }
    .projectName { flex: 0 1 auto; min-width: 0; max-width: 150px; padding-inline-end: 14px; border-inline-end: 1px solid var(--el-border-color-lighter); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; line-height: 14px; color: var(--railText, var(--el-text-color-regular)); }
    .projectDocument { background: transparent; border: 0; border-inline-end: 1px solid var(--shellLine); padding: 0 14px 0 0; cursor: pointer;
      svg { display: none; }
      &:hover, &:focus-visible { color: var(--el-text-color-primary); text-decoration: underline; }
    }
    .backToCanvas { display: inline-flex; align-items: center; flex-shrink: 0; gap: 4px; height: 28px; padding: 0 8px; border: 0; border-radius: 6px; background: var(--el-fill-color-light); color: var(--el-text-color-regular); font: inherit; font-size: 12px; cursor: pointer;
      &:hover { color: var(--el-text-color-primary); background: var(--el-fill-color); }
      &:focus-visible { outline: 2px solid var(--el-color-primary); }
    }
    .panelTitle { flex: 1; font-size: 13px; color: var(--el-text-color-secondary); }
    .workspaceProfile { flex-shrink: 0; }
  }
  .workspaceBody { display: flex; position: relative; flex: 1; min-height: 0;
    .toolRail { display: flex; flex-direction: column; align-items: center; gap: clamp(3px, calc(4dvh - 26px), 12px); flex: 0 0 var(--railWidth); overflow-y: auto; scrollbar-width: none; padding-block: 8px 10px; box-sizing: border-box; z-index: 8;
      &::before, hr { content: ""; flex: 0 0 1px; width: 16px; border: 0; margin: 0; background: var(--shellLine, var(--el-border-color-lighter)); }
      .railButton { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: clamp(5px, 1.1dvh, 10px); flex: 0 0 clamp(46px, 6.5dvh, 56px); width: 48px; padding: 0; color: var(--railText, var(--el-text-color-regular)); background: transparent; border: 0; border-radius: 10px; cursor: pointer; font: inherit; transition: background-color .14s, color .14s;
        svg { stroke-width: 1.5; }
        span { font-size: 10px; line-height: 14px; font-weight: 500; }
        &:hover:not(:disabled) { color: var(--el-text-color-primary); background: var(--tabHover, var(--el-fill-color-light)); }
        &.active:not(:disabled) { color: var(--el-text-color-primary); background: var(--tabActive, var(--el-fill-color)); }
        &:disabled { opacity: .4; cursor: default; }
        &:focus-visible { outline: 2px solid var(--el-color-primary); }
      }
      .railFooter { margin-top: auto;
        :deep(.el-card) { background: transparent; border: 0; box-shadow: none; }
        :deep(.menuContent) { flex-direction: column; gap: clamp(2px, calc(5dvh - 36px), 10px); }
        :deep(.toolButton) { width: 36px; height: 34px; color: var(--railText, var(--el-text-color-regular)); border-radius: 8px; }
        :deep(svg) { stroke-width: 1.6; }
      }
    }
    .workspaceStage { order: 2; position: relative; flex: 1; min-width: 0; min-height: 0; overflow: hidden;
      &.canvasStage { margin: 0 5px 6px 0; border-radius: 16px; background: var(--canvasGridBackground); outline: 1px solid var(--shellLine, var(--el-border-color-lighter)); outline-offset: -1px; }
      .canvasPanel { position: absolute; inset: 0; height: 100%; &.backgroundPanel { opacity: 0; visibility: hidden; pointer-events: none; } }
      :deep(.canvasMenu) { display: none; }
      :deep(.canvasMenuPanel.vue-flow__panel) { left: 10px; top: 10px; max-height: calc(100% - 30px); }
    }
    .railPanel { position: absolute; inset: 0 auto 6px var(--railWidth); display: flex; flex-direction: column; gap: 12px; width: min(270px, calc(100% - var(--railWidth) - 5px)); padding: 14px; box-sizing: border-box; background: var(--el-bg-color-overlay); border: 1px solid var(--el-border-color-lighter); border-radius: 16px; box-shadow: 8px 0 20px #00000014; z-index: 7;
      > header { display: flex; align-items: center; strong { flex: 1; font-size: 13px; } .el-button { margin: 0; padding: 6px; } }
      .railItems { flex: 1; min-height: 0; .nodeEntry { display: flex; align-items: center; gap: 9px; width: 100%; padding: 10px; margin-bottom: 3px; border: 0; border-radius: 7px; color: var(--el-text-color-regular); background: transparent; text-align: start; cursor: pointer; font: inherit; font-size: 12px; span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } &:hover, &.selected { background: var(--el-fill-color); color: var(--el-text-color-primary); } } .panelHint { color: var(--el-text-color-secondary); font-size: 12px; line-height: 1.8; } }
    }
  }
  @media (max-width: 760px) { .workspaceHeader { gap: 5px; padding-inline-end: 6px; .workspaceBrand { margin-inline-end: 0; } .projectName { display: none; }
    .projectDocument { display: inline-flex; flex-shrink: 0; padding-inline-end: 6px;
      span { display: none; }
      svg { display: block; }
    }
  } }
}
</style>

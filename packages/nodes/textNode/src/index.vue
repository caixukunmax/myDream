<template>
  <nodeSkeleton v-bind="nodeProps" class="textStudio" :class="{ emptyStudio: !hasText && !editing }" :style="{ '--textNodeBackground': backgroundColor }"
    :processing="task || generating" :processingText="generating ? '正在生成正文…' : undefined" :bottomVisible="node.selected && generatorVisible" :topVisible="node.selected && !task && (hasText || editing)" topWidth="max-content" :bottomWidth="660">
    <template #top>
      <div v-if="editing && extension === 'md'" ref="inlineToolbarTarget" />
      <div v-else class="textResultToolbar nodrag nopan" @pointerdown.stop @mousedown.stop @dblclick.stop @keydown.stop>
        <el-button text :icon="IconEdit" :disabled="generating || !textReady" title="编辑正文" aria-label="编辑正文" @click="beginEdit" />
        <el-button text :icon="IconBookmarkPlus" :loading="savingPreset" :disabled="!canSavePreset || savedPresetText === outputs.text.value" @click="savePreset">{{ savedPresetText === outputs.text.value ? '已保存预设' : '保存为预设提示词' }}</el-button>
        <el-popover trigger="click" placement="bottom-start" :width="220" :showArrow="false"><template #reference><el-button text :icon="IconDots" title="更多正文操作" aria-label="更多正文操作" /></template><div class="textExtraMenu nodrag nopan" @pointerdown.stop @mousedown.stop @keydown.stop><el-button text :icon="IconCopy" :disabled="!hasText" @click="copyBody">复制正文</el-button><promptTemplates :disabled="generating || !textReady || !!documentState.error || !copyPrompt || preparingPrompt" @select="preparePrompt" /></div></el-popover>
        <el-button text :icon="IconSparkles" :disabled="generating || !textReady || !!documentState.error" title="编辑生成提示词" aria-label="编辑生成提示词" @click="openGenerator" />
        <el-button text :icon="IconDownload" :tag="downloadUrl ? 'a' : 'button'" :href="downloadUrl || undefined" :download="`${nodeProps.label || '文本'}.${extension}`" :disabled="!downloadUrl" title="下载正文" aria-label="下载正文" />
        <el-button text :icon="IconMaximize" :disabled="generating || !textReady && !documentState.error" title="展开编辑" aria-label="展开编辑正文" @click="expandBody" />
      </div>
    </template>
    <div ref="bodyRoot" class="textContent" :class="{ empty: !hasText && !editing, resized, editing }" @dblclick.stop="beginEdit">
      <el-alert v-if="documentState.error" :title="documentState.error" type="error" :closable="false" showIcon><el-button text size="small" :disabled="generating || textReloading" @click="beginEdit">查看并复制当前正文</el-button><el-button text size="small" :disabled="generating" :loading="textReloading" @click="reloadText">重新读取磁盘</el-button></el-alert>
      <teleport :to="expandedBodyTarget || 'body'" :disabled="!fullscreen || !expandedBodyTarget">
        <div v-if="editing" ref="editorRoot" class="textEditing nodrag nopan nowheel" @pointerdown.stop @mousedown.stop @dblclick.stop @keydown.stop>
          <textarea v-if="extension !== 'md'" ref="subtitleInput" v-model="outputs.text.value" class="subtitleEditor" aria-label="编辑字幕原文" :disabled="generating || textReloading" :readonly="!!documentState.error" spellcheck="false" />
          <markdownEditor v-else ref="bodyEditor" v-model="outputs.text.value" compact :toolbarTarget="fullscreen ? expandedToolbarTarget : inlineToolbarTarget" :files="textReady ? textFiles : undefined" :path="textPath" :active="editing" :disabled="generating || textReloading" :readonly="!!documentState.error" ariaLabel="编辑文本内容" @expand="fullscreen ? closeFullscreen() : expandBody()">
            <template #beforeTools><el-popover v-model:visible="backgroundVisible" trigger="click" placement="bottom-start" :width="218" :showArrow="false" popperClass="textFormatPopup" :disabled="generating"><template #reference><el-button text circle title="背景色" aria-label="背景色" :disabled="generating" @mousedown.prevent><span class="backgroundDot" :style="{ background: selectedBackground.color || 'var(--el-text-color-secondary)' }" /></el-button></template><div class="backgroundPalette" @pointerdown.stop @mousedown.prevent @keydown.stop><button v-for="item in backgroundOptions" :key="item.name" type="button" :title="item.name" :aria-label="`背景色：${item.name}`" :aria-pressed="selectedBackground.name === item.name" :style="{ background: item.color || 'var(--el-fill-color-dark)' }" @click="data.background = item.color; backgroundVisible = false">{{ item.color ? '' : '╱' }}</button></div></el-popover></template>
          </markdownEditor>
        </div>
      </teleport>
      <div v-if="!editing && hasText && previewReady" class="textPreview nopan nowheel" tabindex="0" aria-label="文本内容，双击编辑" @keydown.enter.stop.prevent="beginEdit">
        <pre v-if="extension !== 'md'" class="subtitlePreview">{{ outputs.text.value }}</pre><markdownPreview v-else :modelValue="outputs.text.value" :files="textReady ? textFiles : undefined" :path="textPath" :active="previewReady" />
      </div>
      <div v-else-if="!editing && !hasText" class="textEmpty" role="group" aria-label="空文字节点">
        <icon-align-left :size="64" stroke="2" aria-hidden="true" /><div class="tryActions"><small>尝试：</small><el-button text :icon="IconFileText" :disabled="!textReady || generating" @click.stop="beginEdit">自己编写内容</el-button><el-button text :icon="IconMovie" :disabled="!videoAvailable || generating || !textReady" title="创建视频节点并连接当前文字，不自动生成" @click.stop="createVideo">文生视频</el-button><span title="图片反推提示词：尚未接入此快捷流程"><el-button text :icon="IconPhoto" disabled>图片反推提示词</el-button></span><span title="文字生音乐：尚未接入音乐模型"><el-button text :icon="IconMusic" disabled>文字生音乐</el-button></span></div>
      </div>
    </div>
    <template #bottom>
      <teleport :to="generatorTarget || 'body'" :disabled="!generatorExpanded || !generatorTarget">
        <div v-if="generatorVisible" class="textGenerator" :class="{ expanded: generatorExpanded }">
          <div class="generatorHeader"><el-button text :icon="IconBooks" :disabled="generating || !speechInput?.libraryAvailable" @mousedown.prevent @click="speechInput?.openLibrary()">预设提示词</el-button><el-button text :icon="generatorExpanded ? IconMinimize : IconMaximize" :aria-label="generatorExpanded ? '收起文字生成器' : '展开文字生成器'" @click="generatorExpanded = !generatorExpanded" /></div>
          <referenceItem v-if="refList.length" v-model="refList" @preview="setReferencePreview" @remove="removeReference" />
          <promptInput ref="speechInput" v-model="promptModel" v-model:text="prompt" :references="referenceMentions" :materials="materialMentions" :selectMaterial="selectMaterialReference" :selectAsset="selectAssetReference" libraryKind="text" :libraryLabel="node.data.label || '文本节点提示词'" hideControls placeholder="写下你想讲的故事、场景或角色设定。例如：一个来自未来的机器人，在城市屋顶看星星。" ariaLabel="文字生成提示词" />
          <div class="promptFooter"><modelSelect :modelValue="selectedModel ? model : ''" :empty="!models.length" class="modelSelect" filterable :loading="modelsLoading" :disabled="generating" placeholder="选择模型" aria-label="生成模型" noDataText="请先在设置中添加模型" placement="top-start" @update:modelValue="model = $event" @visibleChange="(visible: boolean) => visible && loadModels()"><template v-if="!selectedModel" #prefix><icon-sparkles :size="17" /></template><template #label="{ label }"><modelLabel :label="label" :providerId="selectedModel?.providerId" :modelId="selectedModel?.modelId" /></template><el-option-group v-for="provider in modelGroups" :key="provider.id" :label="provider.label"><el-option v-for="item in provider.models" :key="item.modelId" :label="item.label" :value="getNodeModelKey(item)"><modelLabel :label="item.label" :providerId="item.providerId" :modelId="item.modelId" /></el-option></el-option-group></modelSelect><span class="promptActions"><span title="翻译提示词：暂未支持"><el-button text :icon="IconLanguage" disabled aria-label="翻译提示词，暂未支持" /></span><el-button class="sendButton" :icon="generating ? IconPlayerStop : IconArrowUp" :disabled="!generating && (!prompt.trim() || !selectedModel || !textReady || !!documentState.error)" :title="generating ? '停止生成' : '生成正文'" :aria-label="generating ? '停止生成正文' : '生成正文'" @click="generating ? generationController?.abort() : generateText()" /></span></div>
        </div>
      </teleport>
    </template>
  </nodeSkeleton>
  <teleport :to="workspaceOverlayTarget || 'body'"><section v-if="fullscreen" ref="expandedLayer" class="textBodyOverlay" :class="{ standalone: !workspaceOverlayTarget }" :style="{ '--textNodeBackground': backgroundColor }" role="dialog" aria-modal="true" :aria-label="`展开编辑：${nodeProps.label || '文本'}`" @keydown.tab="trapExpandedFocus" @keydown.stop><header><strong>{{ nodeProps.label || '文本' }}</strong><el-button text :icon="IconX" title="关闭（ESC）" aria-label="关闭正文展开编辑" @click="closeFullscreen" /></header><div ref="expandedToolbarTarget" class="expandedToolbar"><template v-if="extension !== 'md'"><el-button text :icon="IconCopy" @click="copyBody">复制字幕原文</el-button></template></div><div ref="expandedBodyTarget" class="expandedBodyTarget" /></section></teleport>
  <el-dialog v-model="generatorExpanded" class="textGeneratorDialog" width="min(800px, calc(100vw - 32px))" alignCenter appendToBody :showClose="false" :closeOnClickModal="false" destroyOnClose @closed="speechInput?.focus()"><div ref="generatorTarget" class="generatorTarget" /></el-dialog>
</template>

<script setup lang="ts">
import { computed, inject, nextTick, onMounted, onScopeDispose, ref, watch, type Ref } from "vue";
import { useVueFlow } from "@vue-flow/core";
import { ElAlert, ElButton, ElDialog, ElOption, ElOptionGroup, ElPopover, ElMessage, ElMessageBox } from "element-plus";
import { IconEdit, IconFileText, IconSparkles, IconArrowUp, IconBookmarkPlus, IconDots, IconCopy, IconDownload, IconMaximize, IconMinimize, IconX, IconAlignLeft, IconMovie, IconPhoto, IconMusic, IconBooks, IconLanguage, IconPlayerStop } from "@tabler/icons-vue";
import { usePromptLibrary } from "@toonflow/node-shared/promptLibrary";
import { getNodeModelIdentity, getNodeModelKey, nodeSkeleton, nodeTools, useNode, useNodeModelSelection, z, type NodeAiModel, type NodeHandle } from "@toonflow/nodes-scaffold/runtime";
import { groupNodeModels } from "@toonflow/node-shared/groupNodeModels";
import modelLabel from "@toonflow/node-shared/modelLabel";
import modelSelect from "@toonflow/node-shared/modelSelect";
import { useNodeReferences } from "@toonflow/node-shared/useNodeReferences";
import { useMediaToolResult } from "@toonflow/node-shared/mediaTools";
import markdownEditor from "./markdownEditor.vue";
import markdownPreview from "./markdownPreview.vue";
import referenceItem from "@toonflow/node-shared/referenceItem";
import promptInput from "@toonflow/node-shared/promptInput";
import promptTemplates from "./promptTemplates.vue";
import { useNodeDocumentState, type NodeDocumentContext } from "@toonflow/nodes-scaffold/nodeDocument";

type PromptModel = NonNullable<InstanceType<typeof promptInput>["$props"]["modelValue"]>;

defineOptions({
  inheritAttrs: false,
  icon: IconFileText,
  handles: [
    { id: "in", type: "target", dataType: ["VIDEO", "IMAGE", "STRING", "FILE"], label: "视频、图片、文本、文件输入" },
    { id: "text", type: "source", dataType: "STRING", label: "文本输出" },
  ] satisfies NodeHandle[],
});
const { node, nodeProps, outputs, ai, files, nodeEvent, previewReady, copyPrompt, updateNodeInternals } = useNode({
  label: "文本",
  onModelsChanged: () => void loadModels(),
  outputs: { text: { dataType: "STRING", value: "" } },
});
const { refList, referenceMentions, materialMentions, selectMaterialReference, selectAssetReference, setReferencePreview, removeReference } = useNodeReferences();
const { task } = useMediaToolResult(node.id, "text");
const data = computed(() => node.data as typeof node.data & { prompt?: string; promptModel?: PromptModel; model?: string; textPath?: string; textSnapshot?: string; subtitleFormat?: string; background?: string });
const extension = computed(() => data.value.subtitleFormat === "srt" || data.value.subtitleFormat === "vtt" ? data.value.subtitleFormat : "md");
const editing = ref(false);
const fullscreen = ref(false);
const preparingPrompt = ref(false);
async function preparePrompt(prompt: string) {
  if (!copyPrompt || preparingPrompt.value || !textReady.value || documentState.error) return;
  preparingPrompt.value = true;
  try {
    await copyPrompt({ nodeId: node.id, prompt, path: textPath });
    ElMessage.success("已复制提示词、剧本正文和节点引用，可粘贴使用");
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : "复制提示词失败"); }
  finally { preparingPrompt.value = false; }
}
const downloadUrl = ref("");
const documentContext = inject<NodeDocumentContext | undefined>("nodeDocument", undefined);
const resized = computed(() => !documentContext?.targets.has(node.id) && typeof node.style === "object" && !!node.style.height);
watch([() => outputs.value.text.value, () => node.selected || !!documentContext?.targets.has(node.id)], ([text, visible], _previous, onCleanup) => {
  downloadUrl.value = "";
  if (!visible || !text.trim()) return;
  const url = URL.createObjectURL(new Blob([text], { type: extension.value === "md" ? "text/markdown;charset=utf-8" : `text/${extension.value};charset=utf-8` }));
  downloadUrl.value = url;
  onCleanup(() => URL.revokeObjectURL(url));
}, { immediate: true });
const prompt = computed({ get: () => data.value.prompt ?? "", set: (value: string) => { data.value.prompt = value; } });
const model = computed({ get: () => data.value.model ?? "", set: (value: string) => { data.value.model = value; } });
const models = ref<NodeAiModel[]>([]);
const modelsLoading = ref(false);
const generating = ref(false);
const selectedModel = useNodeModelSelection(models, model);
const modelGroups = computed(() => groupNodeModels(models.value));
const textReady = ref(false);
const textReloading = ref(false);
const textPath = `assets/${node.id}/content.md`;
let textFiles: ReturnType<typeof files.getWorkspaceFiles>;
let textLoading: Promise<void> | undefined;
let textSaving = Promise.resolve();
let textSnapshot: Awaited<ReturnType<typeof textFiles.readTextSnapshot>> | undefined;
let textRevision = 0;
const documentState = useNodeDocumentState();
const hasText = computed(() => !!outputs.value.text.value.trim());
const bodyRoot = ref<HTMLElement>(), editorRoot = ref<HTMLElement>(), inlineToolbarTarget = ref<HTMLElement>();
const expandedLayer = ref<HTMLElement>(), expandedToolbarTarget = ref<HTMLElement>(), expandedBodyTarget = ref<HTMLElement>();
const bodyEditor = ref<InstanceType<typeof markdownEditor>>(), subtitleInput = ref<HTMLTextAreaElement>();
const workspaceOverlayTarget = inject<Ref<HTMLElement | undefined> | undefined>("workspaceOverlayTarget", undefined);
const nodeViewActive = inject<Ref<boolean> | undefined>("nodeViewActive", undefined);
const generatorExpanded = ref(false), generatorOpen = ref(false), generatorTarget = ref<HTMLElement>();
const speechInput = ref<InstanceType<typeof promptInput>>();
const generatorVisible = computed(() => !task.value && !editing.value && (!hasText.value || generatorOpen.value || generating.value));
const backgroundOptions = [{ name: "默认", color: "" }, { name: "红色", color: "#ef4444" }, { name: "橙色", color: "#f68b2e" }, { name: "黄色", color: "#e7b641" }, { name: "绿色", color: "#21be6f" }, { name: "青色", color: "#00b7c8" }, { name: "蓝色", color: "#3779e8" }, { name: "紫色", color: "#8751ed" }, { name: "粉色", color: "#ef3d90" }, { name: "灰色", color: "#737373" }];
const selectedBackground = computed(() => backgroundOptions.find(item => item.color === data.value.background) ?? backgroundOptions[0]!);
const backgroundColor = computed(() => selectedBackground.value.color ? `color-mix(in srgb, ${selectedBackground.value.color} 14%, var(--el-bg-color-overlay))` : "var(--el-bg-color-overlay)");
const promptLibrary = usePromptLibrary();
const savingPreset = ref(false), savedPresetText = ref(""), backgroundVisible = ref(false);
const canSavePreset = computed(() => promptLibrary.canSave && hasText.value && textReady.value && !documentState.error && !generating.value && !savingPreset.value);
const flow = useVueFlow();
const videoAvailable = computed(() => !!flow.nodeTypes?.value?.["remote-videoGenerationNode"]);
let generationController: AbortController | undefined;
let disposed = false;
async function beginEdit() {
  if (generating.value || textReloading.value || !textReady.value && !documentState.error) return;
  editing.value = true;
  generatorOpen.value = false;
  generatorExpanded.value = false;
  await nextTick();
  bodyEditor.value?.focus();
  subtitleInput.value?.focus();
  updateNodeInternals();
}
async function expandBody() { await beginEdit(); if (!editing.value) return; fullscreen.value = true; await nextTick(); bodyEditor.value?.focus(); subtitleInput.value?.focus(); }
async function closeFullscreen() { fullscreen.value = false; await nextTick(); bodyEditor.value?.focus(); subtitleInput.value?.focus(); }
async function openGenerator() { editing.value = false; generatorOpen.value = !generatorOpen.value; await nextTick(); speechInput.value?.focus(); }
async function copyBody() { try { await navigator.clipboard.writeText(outputs.value.text.value); ElMessage.success("已复制正文"); } catch (error) { ElMessage.error(error instanceof Error ? error.message : "复制失败，请进入原文选择并复制"); } }
async function savePreset() {
  if (!canSavePreset.value || savedPresetText.value === outputs.value.text.value) return;
  const text = outputs.value.text.value;
  savingPreset.value = true;
  try { await promptLibrary.save({ title: (nodeProps.value.label || "文本节点").slice(0, 80), text, kind: "text" }); if (!disposed) { savedPresetText.value = text; ElMessage.success("提示词已保存"); } }
  catch (error) { if (!disposed) ElMessage.error(error instanceof Error ? error.message : "保存提示词失败"); }
  finally { savingPreset.value = false; }
}
function createVideo() {
  if (!videoAvailable.value || generating.value || !textReady.value) return;
  const target = crypto.randomUUID();
  flow.addNodes({ id: target, type: "remote-videoGenerationNode", position: { x: node.position.x + 440, y: node.position.y }, data: { label: "视频" } });
  flow.addEdges({ id: crypto.randomUUID(), source: node.id, sourceHandle: "text", target, targetHandle: "in" });
}
function exitEditingOutside(event: PointerEvent) {
  if (!editing.value || fullscreen.value || !(event.target instanceof Element)) return;
  if (editorRoot.value?.contains(event.target) || inlineToolbarTarget.value?.contains(event.target) || event.target.closest(".textFormatPopup")) return;
  editing.value = false;
}
function handleEditEscape(event: KeyboardEvent) {
  if (event.key !== "Escape" || !editing.value || event.target instanceof Element && event.target.closest(".textFormatPopup")) return;
  event.preventDefault(); event.stopPropagation();
  if (fullscreen.value) void closeFullscreen(); else editing.value = false;
}
function trapExpandedFocus(event: KeyboardEvent) {
  const targets = [...(expandedLayer.value?.querySelectorAll<HTMLElement>('button:not([disabled]), textarea:not([disabled]), [contenteditable="true"], [tabindex="0"]') ?? [])].filter(element => element.getClientRects().length);
  const first = targets[0], last = targets.at(-1);
  if (!first || !last) return;
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
}
watch(() => node.selected, selected => { if (!selected && !fullscreen.value && !documentContext?.targets.has(node.id)) { editing.value = false; generatorExpanded.value = false; } });
watch(() => (nodeViewActive?.value ?? true) || documentContext?.targets.has(node.id), active => { if (!active) { fullscreen.value = false; editing.value = false; generatorExpanded.value = false; } });
watch([hasText, editing], () => nextTick(updateNodeInternals));
onMounted(() => { window.addEventListener("pointerdown", exitEditingOutside, true); window.addEventListener("keydown", handleEditEscape, true); });
onScopeDispose(() => { disposed = true; generationController?.abort(); window.removeEventListener("pointerdown", exitEditingOutside, true); window.removeEventListener("keydown", handleEditEscape, true); });
function saveText(value: string) {
  const revision = ++textRevision;
  documentState.dirty = true;
  textSaving = textSaving.catch(() => {}).then(async () => {
    if (!textSnapshot) throw new Error("文本尚未加载，无法保存");
    textSnapshot.revision = await textFiles.writeTextSnapshot(textPath, value, textSnapshot);
    textSnapshot.text = value;
    if (revision === textRevision && outputs.value.text.value === value) {
      documentState.dirty = false;
      documentState.error = "";
    }
  }).catch(error => {
    documentState.error = (error as { response?: { data?: { message?: string } } })?.response?.data?.message
      || (error instanceof Error ? error.message : "文本保存失败");
    throw error;
  });
  return textSaving;
}
nodeEvent.on("save", async (reason) => {
  await textLoading;
  if (!textReady.value) throw new Error("文本尚未加载，无法保存");
  if (reason === "reload" && generating.value) throw new Error("文本正在生成，请完成后再刷新节点");
  // 普通编辑已由 watcher 入队；生成中补存当前片段，不因画布保存重复写未改动的文本。
  if (generating.value) saveText(outputs.value.text.value);
  let pending: Promise<void>;
  do {
    pending = textSaving;
    try { await pending; }
    catch { await saveText(outputs.value.text.value); }
  } while (pending !== textSaving);
  if (reason === "reload" && generating.value) throw new Error("文本正在生成，请完成后再刷新节点");
});
onMounted(() => { if (!task.value) textLoading = loadText(); });
watch(task, (current, previous) => { if (!current && previous && data.value.textPath) textLoading = loadText(true); });
async function loadText(fromDisk = false) {
  textReloading.value = true;
  textReady.value = false;
  try {
    if (!node.id || /[\\/]/.test(node.id) || node.id === "." || node.id === "..") throw new Error("节点 ID 不能作为文件夹名称");
    if (data.value.textPath !== undefined && data.value.textPath !== textPath) throw new Error("文本文件路径无效");
    textFiles = files.getWorkspaceFiles();
    if (data.value.textPath || fromDisk) textSnapshot = await textFiles.readTextSnapshot(textPath);
    const value = fromDisk ? textSnapshot!.text : data.value.textSnapshot !== undefined ? data.value.textSnapshot : textSnapshot?.text ?? outputs.value.text.value;
    if (typeof value !== "string") throw new Error("文本内容无效");
    if (!data.value.textPath && !fromDisk) {
      for (const directory of ["assets", `assets/${node.id}`]) {
        await textFiles.mkdir(directory).catch((error: { response?: { data?: { data?: { code?: string } } } }) => {
          if (error.response?.data?.data?.code !== "EEXIST") throw error;
        });
      }
      await textFiles.write(textPath, value, true).catch((error: { response?: { data?: { data?: { code?: string } } } }) => {
        if (error.response?.data?.data?.code !== "EEXIST") throw error;
      });
      textSnapshot = await textFiles.readTextSnapshot(textPath);
      if (textSnapshot.text !== value) throw new Error("文本文件已被其他编辑器修改，请重新加载节点");
    } else if (textSnapshot && textSnapshot.text !== value) {
      textSnapshot.revision = await textFiles.writeTextSnapshot(textPath, value, textSnapshot);
      textSnapshot.text = value;
    }
    outputs.value.text.value = value;
    data.value.textPath = textPath;
    delete data.value.textSnapshot;
    // ACT: 成功落盘后才排除内联正文；迁移失败时画布仍保留原内容。
    if (!Object.hasOwn(outputs.value, "toJSON")) Object.defineProperty(outputs.value, "toJSON", { value: () => ({}) });
    textSaving = Promise.resolve();
    textReady.value = true;
    documentState.dirty = false;
    documentState.error = "";
  } catch (error) {
    documentState.error = (error as { response?: { data?: { message?: string } } })?.response?.data?.message
      || (error instanceof Error ? error.message : "文本加载失败");
    ElMessage.error(documentState.error);
  } finally { textReloading.value = false; }
}

async function reloadText() {
  if (generating.value || textReloading.value) return;
  const confirmed = await ElMessageBox.confirm("重新读取将用磁盘内容替换当前正文。未保存的修改会被放弃，请先复制需要保留的内容。", "重新读取文本", {
    confirmButtonText: "重新读取", cancelButtonText: "取消", type: "warning", closeOnClickModal: false,
  }).then(() => true, () => false);
  if (!confirmed || generating.value || textReloading.value) return;
  const fromDisk = textReady.value || !!textSnapshot || !!data.value.textPath;
  textReloading.value = true;
  textReady.value = false;
  await textSaving.catch(() => {});
  textLoading = loadText(fromDisk);
  await textLoading;
}

watch(() => outputs.value.text.value, async (value) => {
  if (!textReady.value) return;
  documentState.dirty = true;
  if (generating.value) return;
  try { await saveText(value); }
  catch (error) { ElMessage.error(error instanceof Error ? error.message : "文本保存失败"); }
}, { flush: "sync" });
nodeEvent.on("copy", () => {
  if (!textReady.value) throw new Error("文本尚未加载");
  return { textPath: undefined, textSnapshot: outputs.value.text.value };
});

onMounted(() => { if (!task.value) void loadModels(); });

async function loadModels() {
  if (modelsLoading.value) return;
  modelsLoading.value = true;
  try {
    models.value = await ai.getModels();
    if (!model.value) {
      const first = modelGroups.value[0]?.models[0];
      model.value = first ? getNodeModelKey(first) : "";
    }
  } catch (error) {
    if (error instanceof Error && error.name !== "AbortError") ElMessage.error(error.message);
  } finally {
    modelsLoading.value = false;
  }
}

async function generateText() {
  const choice = selectedModel.value;
  if (!textReady.value || documentState.error || generating.value || !choice || !prompt.value.trim()) return;
  generatorOpen.value = true;
  generating.value = true;
  const controller = new AbortController();
  generationController = controller;
  let text = "";
  try {
    if (refList.value.some(item => item.value === undefined)) throw new Error("引用节点暂无内容，请先补充引用内容");
    const references = refList.value
      .filter(item => item.value !== undefined && (item.dataType === "STRING" || item.dataType === "IMAGE" || item.dataType === "VIDEO" || item.dataType === "FILE"))
      .map(item => item.dataType === "STRING" ? { dataType: item.dataType, value: item.value } : { dataType: item.dataType, value: { ...item.value } });
    const input = { ...getNodeModelIdentity(choice), prompt: prompt.value.trim(), references };
    const directory = references.some(item => item.dataType !== "STRING") ? (await textFiles.list()).directory : undefined;
    const result = await ai.generate({
      ...input,
      signal: controller.signal,
      directory,
      onEvent(event) {
        if (event.type === "text") outputs.value.text.value = text += event.delta;
      },
    });
    outputs.value.text.value = result.text;
  } catch (error) {
    if (error instanceof Error && error.name !== "AbortError") ElMessage.error(error.message);
  } finally {
    // 卸载会取消请求并停止 watcher，生成收尾必须自行保存已收到的正文。
    try { await saveText(outputs.value.text.value); }
    catch (error) { ElMessage.error(error instanceof Error ? error.message : "文本保存失败"); }
    generating.value = false;
    generationController = undefined;
  }
}
const promptModel = computed({ get: () => data.value.promptModel ?? [], set: (value: PromptModel) => { data.value.promptModel = value; } });

nodeTools.register({
  name: "setText",
  description: "修改此节点的文本输出",
  parameters: z.strictObject({ text: z.string() }),
  async execute({ text }) {
    if (!textReady.value) throw new Error("文本尚未加载");
    if (generating.value) throw new Error("文本生成中，请稍后修改");
    if (outputs.value.text.value === text) await saveText(text);
    else { outputs.value.text.value = text; await textSaving; }
    return { text };
  },
});
</script>

<style lang="scss" scoped>
:global(.nodeSkeleton.textStudio) { width: 350px; }
:global(.nodeSkeleton.textStudio .contentCard) { border-radius: 16px; background: var(--textNodeBackground); min-height: 200px !important; }
:global(.nodeSkeleton.textStudio .contentCard.selected) { border-color: var(--el-text-color-regular) !important; box-shadow: none; }
:global(.nodeSkeleton.textStudio .contentCard > .el-card__body) { padding: 0 !important; }
:global(.nodeSkeleton.textStudio.emptyStudio .contentCard) { min-height: 350px !important; }
:global(.nodeSkeleton.textStudio.resized .contentCard) { min-height: 100px !important; }
:global(.nodeSkeleton.textStudio .titleBar) { font-size: 13px; color: var(--el-text-color-secondary); padding: 0 2px 6px; }
:global(.nodeSkeleton.textStudio .topSlot) { bottom: calc(100% + 10px); }
:global(.nodeSkeleton.textStudio .bottomSlot) { padding-top: 12px; }
:global(.nodeSkeleton.textStudio.documentNode) { width: 100%; }
.textContent { min-height: 200px; height: 200px;
  &.resized { height: 100%; min-height: 0; }
  &.empty { height: 348px; }
  .textPreview { height: 100%; overflow: auto; overscroll-behavior: contain; padding: 14px 16px; box-sizing: border-box; user-select: none; }
  .subtitlePreview { white-space: pre-wrap; font: 14px/1.5 var(--el-font-family); margin: 0; }
  .textEmpty { height: 100%; min-height: 300px; padding: 40px 24px 24px; display: flex; flex-direction: column; gap: 28px; > svg { align-self: center; color: var(--el-text-color-placeholder); } .tryActions { display: grid; gap: 5px; small { color: var(--el-text-color-secondary); margin-bottom: 5px; } :deep(.el-button) { justify-content: flex-start; margin: 0; padding: 0 10px; height: 34px; } } }
}
.textEditing { width: 100%; height: 100%; min-height: 0; .subtitleEditor { display: block; width: 100%; height: 100%; border: 0; outline: 0; padding: 14px 16px; resize: none; background: transparent; color: var(--el-text-color-primary); font: 14px/1.5 var(--el-font-family); } }
.textResultToolbar { display: flex; align-items: center; gap: 1px; padding: 4px; border: 1px solid var(--el-border-color-lighter); border-radius: 12px; background: var(--el-bg-color-overlay); box-shadow: 0 4px 16px #0002; :deep(.el-button) { margin: 0; min-width: 30px; height: 30px; padding: 0 6px; } }
.textExtraMenu { display: grid; gap: 4px; :deep(.el-button) { margin: 0; justify-content: flex-start; } }
.backgroundDot { display: block; width: 19px; height: 19px; border: 1px solid #ffffff30; border-radius: 50%; }
.backgroundPalette { display: grid; grid-template-columns: repeat(5,1fr); gap: 12px; padding: 5px; button { width: 27px; height: 27px; border-radius: 50%; border: 1px solid #ffffff25; color: var(--el-text-color-primary); cursor: pointer; &[aria-pressed="true"] { outline: 2px solid var(--el-text-color-primary); outline-offset: 3px; } } }
.textGenerator { display: flex; flex-direction: column; min-height: 176px; padding: 10px 12px; border: 1px solid var(--el-border-color-lighter); border-radius: 20px; background: var(--el-bg-color-overlay); box-shadow: 0 4px 18px #0002;
  .generatorHeader { display: flex; justify-content: space-between; align-items: center; :deep(.el-button) { height: 25px; padding: 0 7px; margin: 0; font-size: 12px; } }
  :deep(.promptInputWrap) { flex: 1; min-height: 90px; .promptInput { margin: 3px 0; min-height: 80px; } }
  .promptFooter { display: flex; align-items: center; gap: 12px; justify-content: space-between; .modelSelect { width: 190px; min-width: 0; :deep(.el-select__wrapper) { padding: 0; box-shadow: none; background: transparent; } } .promptActions { display: flex; align-items: center; gap: 5px; :deep(.el-button) { margin: 0; height: 32px; padding: 0 7px; } .sendButton { width: 34px; border-radius: 12px; --el-button-bg-color: var(--el-text-color-primary); --el-button-text-color: var(--el-bg-color); --el-button-border-color: transparent; } } }
  &.expanded { height: 590px; max-height: calc(100dvh - 64px); min-height: 240px; :deep(.promptInputWrap) { min-height: 0; overflow: auto; .promptInput { height: 100%; min-height: 0; margin: 0; box-sizing: border-box; } } }
}
.textBodyOverlay { position: absolute; inset: 0 0 0 56px; z-index: 1000; background: var(--el-bg-color); display: flex; flex-direction: column; color: var(--el-text-color-primary); &.standalone { position: fixed; inset: 0; } header { height: 56px; flex-shrink: 0; display: flex; align-items: center; justify-content: space-between; padding: 0 24px; border-bottom: 1px solid var(--el-border-color-lighter); } .expandedToolbar { display: flex; justify-content: center; padding: 8px 12px 14px; flex-shrink: 0; } .expandedBodyTarget { width: min(350px, calc(100% - 48px)); flex: 1; min-height: 0; margin: 0 auto 24px; overflow: hidden; } }
:global(.textGeneratorDialog) { padding: 0; background: transparent; box-shadow: none; border: 0; }
:global(.textGeneratorDialog .el-dialog__header) { display: none; }
:global(.textGeneratorDialog .el-dialog__body) { padding: 0; }
</style>

<template>
  <nodeSkeleton
    v-bind="nodeProps"
    class="imageStudio"
    :titleDetail="resolution"
    :processing="running || uploading || uploadingReference"
    :processingText="running ? `生成中 · 已用时 ${generationElapsed}` : undefined"
    v-model:bottomVisible="node.selected"
    :topVisible="node.selected"
    topWidth="max-content"
    :downloadUrl="previewUrl"
    :downloadName="outputFile?.url.split(/[\\/]/).at(-1)"
    @fullscreen="previewVisible = true"
    :bottomWidth="660"
    :mediaAspect="previewUrl || inpaintGuideUrl ? imageAspect : 0">
    <template v-if="editor?.mode" #top><div ref="paintToolbar" /></template>
    <template #topActions>
      <el-button :icon="IconBrush" :disabled="toolDialog?.busy || generating || deleting || uploading || lighting?.generating || multiAngle?.generating || panorama?.busy || !previewUrl || gridSplit?.splitting" text title="局部重绘" aria-label="局部重绘" @click.stop="startEditor('inpaint')">局部重绘</el-button>
      <el-button :icon="IconSun" :disabled="toolDialog?.busy || generating || deleting || uploading || lighting?.generating || multiAngle?.generating || panorama?.busy || !previewUrl || gridSplit?.splitting" text title="调整光线" aria-label="调整光线" @click.stop="openLighting">调整光线</el-button>
      <el-button :icon="IconCameraRotate" :disabled="toolDialog?.busy || generating || deleting || uploading || lighting?.generating || multiAngle?.generating || panorama?.busy || !previewUrl || gridSplit?.splitting" text title="多角度" aria-label="多角度" @click.stop="openMultiAngle">多角度</el-button>
      <el-button :icon="IconLayoutGrid" :disabled="toolDialog?.busy || generating || deleting || uploading || lighting?.generating || multiAngle?.generating || panorama?.busy || !previewUrl" :loading="gridSplit?.splitting" text title="分格切图" aria-label="分格切图" @click.stop="gridSplit?.open($event)">分格切图</el-button>
      <mediaToolMenu ref="toolMenu" :tools="imageTools" quickTool="realEsrgan" :source="outputFile" sourceKind="image" :importSource="setImageFile" :disabled="toolsDisabled || toolDialog?.busy" @select="openTool($event)">
        <template #beforeTools="{ close }"><el-button class="panoramaButton" :icon="IconPanoramaHorizontal" :disabled="toolsDisabled || toolDialog?.busy || !previewUrl" text @click.stop="close(); panorama?.open($event)">全景图</el-button></template>
      </mediaToolMenu>
    </template>
    <template #topRightActions>
      <el-button :icon="IconPencil" :disabled="toolDialog?.busy || generating || deleting || uploading || lighting?.generating || multiAngle?.generating || panorama?.busy || !previewUrl || gridSplit?.splitting" text title="标记" aria-label="标记" @click.stop="startEditor('mark')" />
    </template>
    <mediaNodePreview v-model:resolution="resolution" :src="previewUrl || inpaintGuideUrl" class="imageContent nopan">
      <div v-if="node.selected && !editor?.mode" class="previewCorner nodrag" @pointerdown.stop @mousedown.stop @dblclick.stop>
        <el-button :icon="IconTransfer" :loading="uploading" :disabled="toolsDisabled || toolDialog?.busy" text circle title="替换当前图片" aria-label="替换当前图片" @click.stop="toolMenu?.replaceSource('替换当前图片')" />
        <mediaHistory compact mediaType="image" :current="outputFile" :disabled="toolsDisabled || toolDialog?.busy" @select="outputs.image = { dataType: 'IMAGE', value: $event }" />
      </div>
      <imageEditor
        v-if="previewUrl"
        ref="editor"
        :src="previewUrl"
        :toolbarTarget="paintToolbar"
        :disabled="generating || deleting || uploading || lighting?.generating || multiAngle?.generating || panorama?.busy"
        alt="生成图片"
        @load="resizeImage"
        @error="showNodeError('无法预览该图片', '图片预览失败')" />
      <div v-else-if="inpaintGuideUrl" class="inpaintGuide">
        <img :src="inpaintGuideUrl" alt="局部重绘标注图" draggable="false" @load="resizeImage" @error="showNodeError('无法读取重绘标注图', '重绘标注读取失败')" />
        <span>红色标注为重绘区域</span>
      </div>
      <div v-else class="imageEmpty" role="group" aria-label="暂无生成图片">
        <icon-photo-ai :size="48" stroke="1.25" aria-hidden="true" />
        <el-button text :icon="IconUpload" :disabled="toolsDisabled || toolDialog?.busy" @click.stop="toolMenu?.replaceSource('导入当前图片')">导入当前图片</el-button>
      </div>
    </mediaNodePreview>
    <template v-if="editor?.mode !== 'mark'" #bottom>
      <div v-if="lightingVisible" ref="lightingTarget" />
      <div v-else-if="multiAngleVisible" ref="multiAngleTarget" />
      <div v-else class="creationPanel">
      <div v-if="editor?.mode !== 'inpaint'" class="creationStrip" role="group" aria-label="图片创作选项"><span v-for="item in creativeOptions" :key="item.label" :title="`${item.label}预设：暂未支持`"><button type="button" disabled :aria-label="`${item.label}预设，暂未支持`"><component :is="item.icon" :size="22" /><span>{{ item.label }}</span></button></span></div>
      <el-card class="promptCard" shadow="never" :bodyStyle="{ padding: '10px 12px 8px' }">
        <div class="promptSources">
          <el-button text :icon="IconPlus" :disabled="editorLocked" :loading="uploadingReference" title="添加参考图，不替换当前图片" aria-label="上传参考图" @click="referenceFileInput?.click()">上传参考</el-button>
          <input ref="referenceFileInput" type="file" accept="image/*" hidden @change="uploadReference" />
          <el-button text :icon="IconLayoutGrid" :disabled="editorLocked || !promptEditor" @mousedown.prevent @click="promptEditor?.insertText('@')">画布参考</el-button>
          <el-button text :icon="IconFolder" :disabled="editorLocked" @click="selectAssetReference().catch(error => showNodeError(error, '引用素材失败'))">素材库</el-button>
          <el-button text :icon="IconBooks" :disabled="editorLocked || !promptEditor?.libraryAvailable" @mousedown.prevent @click="promptEditor?.openLibrary()">预设提示词</el-button>
          <el-dropdown trigger="click"><el-button text :icon="IconDots" aria-label="更多图片创作选项">更多</el-button><template #dropdown><el-dropdown-menu><el-dropdown-item disabled>提示词润色 · 暂未支持</el-dropdown-item><el-dropdown-item disabled>提示词翻译 · 暂未支持</el-dropdown-item></el-dropdown-menu></template></el-dropdown>
          <el-button class="expandPrompt" text :icon="IconMaximize" :disabled="!promptEditor" title="展开编辑提示词" aria-label="展开编辑提示词" @mousedown.prevent @click="promptEditor?.expand()" />
        </div>
        <el-button v-if="inpaintGuideUrl && editor?.mode !== 'inpaint'" class="inpaintInfo" text :icon="IconBrush" @click="inpaintPreviewVisible = true">查看重绘标注</el-button>
        <referenceItem
          v-if="refList.length"
          v-model="refList"
          @preview="setReferencePreview"
          @remove="removeReference" />
        <promptInput v-if="editor?.mode === 'inpaint'" ref="promptEditor" v-model="data.inpaintPromptModel" v-model:text="data.inpaintPrompt" :references="referenceMentions" :materials="materialMentions" :selectMaterial="selectMaterialReference" :selectAsset="selectAssetReference" libraryKind="image" :libraryLabel="node.data.label || '图片编辑提示词'" expandable hideControls />
        <promptInput v-else ref="promptEditor" v-model="data.promptModel" v-model:text="data.prompt" :references="referenceMentions" :materials="materialMentions" :selectMaterial="selectMaterialReference" :selectAsset="selectAssetReference" libraryKind="image" :libraryLabel="node.data.label || '图片生成提示词'" expandable hideControls />
        <div class="promptMeta">总字数 {{ promptCharacterCount }}</div>
        <div class="promptFooter">
          <modelSelect
            media
            v-if="editor?.mode !== 'inpaint'"
            :empty="!models.length"
            :modelValue="selectedModel ? data.model : ''"
            class="modelSelect"
            filterable
            :loading="modelsLoading"
            :disabled="generating || deleting"
            :placeholder="data.model && !modelsLoading ? '模型不可用' : '选择模型'"
            aria-label="生成模型"
            noDataText="请先在设置中添加图片模型"
            placement="top-start"
            @update:modelValue="selectModel"
            @visibleChange="(visible: boolean) => visible && loadModels().catch((error) => showNodeError(error, '模型读取失败'))">
            <template v-if="!selectedModel" #prefix><icon-sparkles :size="17" /></template>
            <template #label="{ label }"><modelLabel :label="label" :providerId="selectedModel?.providerId" :modelId="selectedModel?.modelId" /></template>
            <el-option-group v-for="provider in modelGroups" :key="provider.id" :label="provider.label">
              <el-option
                v-for="item in provider.models"
                :key="item.modelId"
                :label="item.label"
                :value="getNodeModelKey(item)">
                <modelLabel :label="item.label" :providerId="item.providerId" :modelId="item.modelId" />
              </el-option>
            </el-option-group>
          </modelSelect>
          <imageGenerationSettings
            v-if="editor?.mode !== 'inpaint'"
            v-model:size="data.size"
            v-model:ratio="data.ratio"
            v-model:other="data.other"
            :model="selectedModel"
            :sizes="sizeOptions"
            :ratios="ratioOptions"
            :disabled="generating || deleting || !selectedModel" />
          <el-button v-if="editor?.mode === 'inpaint'" class="confirmButton" type="primary" :icon="IconCheck" :loading="editor.busy" :disabled="deleting || uploading || uploadingReference || !generationPrompt" @click="confirmInpaint().catch(error => showNodeError(error, '重绘节点创建失败'))">确认</el-button>
          <div v-else class="generationActions">
            <mediaPrice v-if="priceInput" :quote="mediaQuote" />
            <el-button
              class="sendButton"
              :icon="running ? IconPlayerStop : IconArrowUp"
              :disabled="costBlocked || toolDialog?.busy || cancelling || deleting || uploading || uploadingReference || (!generating && (editor?.busy || (!pendingRecovery && (!generationPrompt || !selectedModel))))"
              :title="running ? '停止生成' : pendingRecovery ? '复查任务' : '生成图片'"
              :aria-label="running ? '停止生成' : pendingRecovery ? '复查任务' : '生成图片'"
              @click="running ? generationState.cancel().catch(error => showNodeError(error, '停止生成失败')) : startGeneration().catch((error) => showNodeError(error, '图片生成失败'))" />
          </div>
        </div>
      </el-card>
      </div>
    </template>
  </nodeSkeleton>
  <mediaToolDialog ref="toolDialog" :file="outputFile" :src="imagePreviewUrl" :disabled="toolsDisabled" :run="runImageTool" />
  <imageLighting v-if="lightingVisible" ref="lighting" :src="imagePreviewUrl" :source="outputFile" :target="lightingTarget" :disabled="generating || deleting || uploading || gridSplit?.splitting" @close="lightingVisible = false" />
  <imageMultiAngle v-if="multiAngleVisible" ref="multiAngle" :src="imagePreviewUrl" :source="outputFile" :target="multiAngleTarget" :disabled="generating || deleting || uploading || gridSplit?.splitting" @close="multiAngleVisible = false" />
  <imagePanorama ref="panorama" :src="imagePreviewUrl" :source="outputFile" :disabled="generating || deleting || uploading || editor?.busy || lighting?.generating || multiAngle?.generating || gridSplit?.splitting" @open="openPanorama" />
  <imageGridSplit ref="gridSplit" :src="imagePreviewUrl" :disabled="generating || deleting || uploading || lighting?.generating || multiAngle?.generating || panorama?.busy" :active="node.selected && !toolDialog?.visible" />
  <el-image-viewer v-if="inpaintPreviewVisible && inpaintGuideUrl" :urlList="[inpaintGuideUrl]" teleported @close="inpaintPreviewVisible = false" />
  <el-image-viewer
    v-if="previewVisible && previewUrl"
    :urlList="[imagePreviewUrl]"
    teleported
    @close="previewVisible = false" />
</template>

<script setup lang="ts">
import mediaNodePreview from "@toonflow/node-shared/mediaNodePreview";
import { computed, nextTick, onMounted, onScopeDispose, ref, shallowRef, watch } from "vue";
import { useVueFlow } from "@vue-flow/core";
import { ElButton, ElCard, ElOption, ElOptionGroup, ElImageViewer, ElDropdown, ElDropdownMenu, ElDropdownItem } from "element-plus";
import { IconCheck, IconPhotoAi, IconSparkles, IconArrowUp, IconPlayerStop, IconTransfer, IconLayoutGrid, IconBrush, IconPencil, IconSun, IconCameraRotate, IconPanoramaHorizontal, IconUpload, IconPlus, IconFolder, IconBooks, IconDots, IconMaximize, IconPalette, IconMasksTheater } from "@tabler/icons-vue";
import { useNodePersistence } from "@toonflow/nodes-scaffold/nodeDocument";
import { uploadNodeFile } from "@toonflow/nodes-scaffold/workspaceFiles";
import { findNodeModel, getNodeModelIdentity, getNodeModelKey, nodeSkeleton, nodeTools, useNode, useNodeModelMemory, useNodeModelSelection, z, type NodeMediaModel, type NodeImageRequest, type NodeHandle } from "@toonflow/nodes-scaffold/runtime";
import { groupNodeModels } from "@toonflow/node-shared/groupNodeModels";
import { getMediaMimeType } from "@toonflow/node-shared/mediaTypes";
import mediaToolMenu from "@toonflow/node-shared/mediaToolMenu";
import mediaToolDialog from "@toonflow/node-shared/mediaToolDialog";
import type { MediaToolSelection } from "@toonflow/node-shared/mediaTools";
import { imageTools, runImageTool } from "@toonflow/node-image/imageTools";
import modelLabel from "@toonflow/node-shared/modelLabel";
import modelSelect from "@toonflow/node-shared/modelSelect";
import { showNodeError } from "@toonflow/node-shared/showNodeError";
import { useNodeGeneration } from "@toonflow/node-shared/useNodeGeneration";
import { useNodeReferences } from "@toonflow/node-shared/useNodeReferences";
import { getModelFormValues, useImageModelForm } from "@toonflow/node-shared/useModelForm";
import promptInput from "@toonflow/node-shared/promptInput";
import referenceItem from "@toonflow/node-shared/referenceItem";
import mediaHistory from "@toonflow/node-shared/mediaHistory";
import mediaPrice from "@toonflow/node-shared/mediaPrice";
import { useMediaPrice } from "@toonflow/node-shared/useMediaPrice";
import imageGridSplit from "@toonflow/node-image/imageGridSplit";
import imageEditor from "@toonflow/node-image/imageEditor";
import { buildInpaintRequest, useImageInpaint, type ImageInpaint } from "@toonflow/node-image/imageInpaint";
import imageLighting from "@toonflow/node-image/imageLighting";
import imagePanorama from "@toonflow/node-image/imagePanorama";
import imageMultiAngle from "@toonflow/node-image/imageMultiAngle";
import imageGenerationSettings from "@toonflow/node-shared/imageGenerationSettings";

defineOptions({
  inheritAttrs: false,
  icon: IconPhotoAi,
  handles: [
    { id: "in", type: "target", dataType: ["IMAGE", "STRING"], label: "图片、文本输入" },
    { id: "image", type: "source", dataType: "IMAGE", label: "图片输出" },
  ] satisfies NodeHandle[],
});
const { id, node, nodeProps, nodeEvent, outputs, files, ai, updateNodeInternals } = useNode({
  label: "图片生成",
  onModelsChanged: () => void refreshProviderModels(),
});
type PromptModel = NonNullable<InstanceType<typeof promptInput>["$props"]["modelValue"]>;
const data = computed(() => node.data as { prompt: string; promptModel: PromptModel; inpaintPrompt: string; inpaintPromptModel: PromptModel; model: string; size: string; ratio: string; other: Record<string, unknown>; inpaint?: ImageInpaint });
data.value.prompt ??= "";
data.value.promptModel ??= [];
data.value.inpaintPrompt ??= "";
data.value.inpaintPromptModel ??= [];
data.value.model ??= "";
data.value.size ??= "";
data.value.ratio ??= "16:9";
data.value.other ??= {};
const { refList, referenceMentions, materialMentions, selectMaterialReference, selectAssetReference, setReferencePreview, removeReference } = useNodeReferences();
const models = shallowRef<NodeMediaModel[]>([]);
const modelsLoading = ref(false);
const uploading = ref(false);
const uploadingReference = ref(false);
const flow = useVueFlow();
const nodePersistence = useNodePersistence();
const promptEditor = ref<InstanceType<typeof promptInput>>();
const referenceFileInput = ref<HTMLInputElement>();
const editorLocked = computed(() => toolsDisabled.value || uploadingReference.value || !!toolDialog.value?.busy);
const promptCharacterCount = computed(() => Array.from(editor.value?.mode === "inpaint" ? data.value.inpaintPrompt : data.value.prompt).length);
const creativeOptions = [{ label: "风格", icon: IconMasksTheater }, { label: "配色", icon: IconPalette }, { label: "构图", icon: IconLayoutGrid }];
const toolMenu = ref<InstanceType<typeof mediaToolMenu>>();
const toolDialog = ref<InstanceType<typeof mediaToolDialog>>();
const toolsDisabled = computed(() => !!(generating.value || deleting.value || uploading.value || uploadingReference.value || editor.value?.busy || lighting.value?.generating || multiAngle.value?.generating || gridSplit.value?.splitting || panorama.value?.busy));
const gridSplit = ref<InstanceType<typeof imageGridSplit>>();
const editor = ref<InstanceType<typeof imageEditor>>();
const generateInpaint = useImageInpaint((input, signal, recoveryData) => generationState.generate("image", input, signal, recoveryData));
const paintToolbar = ref<HTMLElement>();
const lighting = ref<InstanceType<typeof imageLighting>>();
const lightingTarget = ref<HTMLElement>();
const lightingVisible = ref(false);
const multiAngle = ref<InstanceType<typeof imageMultiAngle>>();
const multiAngleTarget = ref<HTMLElement>();
const multiAngleVisible = ref(false);
const panorama = ref<InstanceType<typeof imagePanorama>>();
let disposed = false;
const deleting = ref(false);
const previewVisible = ref(false);
const inpaintPreviewVisible = ref(false);
const imageAspect = ref(0);
const resolution = ref("");
let generationController: AbortController | undefined;
let generation: Promise<void> | undefined;
let modelsRequest: Promise<void> | undefined;
const selectedModel = useNodeModelSelection(models, computed({ get: () => data.value.model, set: value => { data.value.model = value; } }));
const modelMemory = useNodeModelMemory("image");
const { sizeOptions, ratioOptions } = useImageModelForm(data, selectedModel);
const modelGroups = computed(() => groupNodeModels(models.value));
const generationPrompt = computed(() =>
  [
    (editor.value?.mode === "inpaint" ? data.value.inpaintPrompt : data.value.prompt).trim(),
    ...refList.value.flatMap((item, index) => (item.dataType === "STRING" && item.value?.trim() ? [`参考 ${index + 1}：\n${item.value.trim()}`] : [])),
  ]
    .filter(Boolean)
    .join("\n\n")
);
const generationInput = computed<Omit<NodeImageRequest, "directory"> | undefined>(() => {
  const choice = selectedModel.value;
  if (!choice) return;
  const inpaint = data.value.inpaint;
  const references = refList.value.filter(item => !inpaint || item.dataType !== "IMAGE" || item.value?.url !== inpaint.source);
  const input = {
    ...getNodeModelIdentity(choice),
    prompt: generationPrompt.value,
    size: data.value.size,
    ratio: data.value.ratio,
    other: Object.keys(data.value.other).length ? { ...data.value.other } : undefined,
    outputDirectory: `assets/${id}`,
    images: references.flatMap(item => item.dataType === "IMAGE" && item.value ? [{ path: item.value.url, mimeType: item.value.mimeType }] : []),
  };
  if (inpaint) {
    let imageIndex = 3 + (inpaint.images?.length ?? 0);
    const mapping = refList.value.flatMap((item, index) => item.dataType === "IMAGE" && item.value
      ? [`参考 ${index + 1} / {{ref ${index + 1}}} 对应第 ${item.value.url === inpaint.source ? 1 : imageIndex++} 张图`] : []);
    if (mapping.length) input.prompt += `\n当前节点参考编号对应关系：${mapping.join("；")}。`;
  }
  return input;
});
const priceInput = computed(() => {
  const input = generationInput.value;
  const inpaint = data.value.inpaint;
  if (!input || inpaint && !Array.isArray(inpaint.images)) return;
  return inpaint ? buildInpaintRequest(input, inpaint) : input;
});
const mediaQuote = useMediaPrice(ai, "image", () => priceInput.value, () => selectedModel.value?.supportsPrice === true);
const generationState = useNodeGeneration(outputs, () => generationController?.abort(), {
  ai,
  models,
  quote: mediaQuote,
  async recover([results = []], [task], signal) {
    if (!task?.recoveryData) return results;
    const recovery = task.recoveryData as { input: NodeImageRequest; inpaint: ImageInpaint };
    if (!recovery.input || !recovery.inpaint) throw new Error("局部重绘任务缺少恢复素材");
    return generateInpaint(recovery.input, recovery.inpaint, signal, results.filter(result => result.mediaType === "image"));
  },
});
const { generating, running, costBlocked, pendingRecovery, cancelling } = generationState;
const generationClock = ref(Date.now());
const generationTimer = setInterval(() => { if (running.value) generationClock.value = Date.now(); }, 1000);
onScopeDispose(() => clearInterval(generationTimer));
const generationElapsed = computed(() => {
  const seconds = Math.max(0, Math.floor((generationClock.value - (generationState.startedAt.value ?? generationClock.value)) / 1000));
  return `${Math.floor(seconds / 60).toString().padStart(2, "0")}:${(seconds % 60).toString().padStart(2, "0")}`;
});
watch(generating, value => { if (!value && !disposed && !deleting.value && !models.value.length) void loadModels().catch(error => showNodeError(error, "模型读取失败")); });
const outputFile = computed(() => outputs.value.image?.dataType === "IMAGE" ? outputs.value.image.value : undefined);
const inpaintGuideUrl = files.useFileUrl(
  () => data.value.inpaint?.guide ? { url: data.value.inpaint.guide, mimeType: "image/png" } : undefined,
  error => showNodeError(error, "重绘标注读取失败")
);
const previewUrl = files.useFileUrl(
  outputFile,
  (error) => showNodeError(error, "图片读取失败")
);
const imagePreviewUrl = computed(() => editor.value?.previewSrc || previewUrl.value);

onMounted(() => {
  window.addEventListener("toonflow:plugin-installed", refreshProviderModels);
  window.addEventListener("toonflow:provider-config-changed", refreshProviderModels);
  void loadModels().catch(error => { if (!disposed) showNodeError(error, "模型读取失败"); });
});
onScopeDispose(() => {
  disposed = true;
  window.removeEventListener("toonflow:plugin-installed", refreshProviderModels);
  window.removeEventListener("toonflow:provider-config-changed", refreshProviderModels);
  generationController?.abort();
});

async function refreshProviderModels(event?: Event) {
  if (event?.type === "toonflow:plugin-installed" && (event as CustomEvent<{ type?: string }>).detail?.type !== "provider") return;
  try {
    await generation;
    if (!disposed && !deleting.value) await loadModels();
  } catch (error) {
    if (!disposed) showNodeError(error, "模型读取失败");
  }
}

async function uploadReference(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file || editorLocked.value) return;
  const context = nodePersistence?.();
  if (!context) return void showNodeError("当前节点没有工作区上下文", "上传参考图失败");
  uploadingReference.value = true;
  try {
    const mimeType = getMediaMimeType(file);
    if (!mimeType.startsWith("image/")) throw new Error("请选择图片文件");
    if (!file.size || file.size > 100 * 1024 * 1024) throw new Error("参考图不能为空且不能超过 100 MB");
    if (!flow.nodeTypes?.value?.["remote-imageNode"]) throw new Error("请先安装并启用图片素材节点");
    const sourceId = crypto.randomUUID();
    const url = await uploadNodeFile(files.getWorkspaceFiles(), sourceId, file);
    const current = nodePersistence?.();
    if (disposed || flow.findNode(id) !== node || current?.directory !== context.directory || current?.canvasPath !== context.canvasPath) return;
    flow.addNodes({ id: sourceId, type: "remote-imageNode", position: { x: node.position.x - 300, y: node.position.y + refList.value.length * 32 }, data: { label: file.name, outputs: { image: { dataType: "IMAGE", value: { url, mimeType } } } } });
    flow.addEdges({ id: crypto.randomUUID(), source: sourceId, sourceHandle: "image", target: id, targetHandle: "in" });
  } catch (error) {
    if (!disposed) showNodeError(error, "上传参考图失败");
  } finally { uploadingReference.value = false; }
}

async function setImageFile(file: File, canCommit?: () => boolean): Promise<string | void> {
  if (canCommit && !canCommit()) return;
  if (toolDialog.value?.busy || generating.value || deleting.value || uploading.value || uploadingReference.value || lighting.value?.generating || multiAngle.value?.generating || panorama.value?.busy || disposed) return;
  const mimeType = getMediaMimeType(file);
  if (!mimeType.startsWith("image/")) return void showNodeError("请选择图片文件", "图片替换失败");
  if (!file.size || file.size > 100 * 1024 * 1024) return void showNodeError("图片不能为空且不能超过 100 MB", "图片替换失败");
  uploading.value = true;
  try {
    const workspace = files.getWorkspaceFiles();
    const url = await files.uploadFile(file);
    if (canCommit && (disposed || !canCommit())) return;
    if (disposed) {
      await workspace.remove(url);
      return;
    }
    // ACT: 保留历史输出文件，避免破坏撤销记录和复制节点的引用。
    outputs.value.image = { dataType: "IMAGE", value: { url, mimeType } };
    return url;
  } catch (error) {
    showNodeError(error, "图片替换失败");
  } finally {
    uploading.value = false;
  }
}

function loadModels() {
  if (modelsRequest) return modelsRequest;
  modelsLoading.value = true;
  modelsRequest = ai.getMediaModels().then((items) => {
    if (disposed || generating.value || deleting.value) return;
    models.value = items.filter((item) => item.type === "image");
    // ACT: 只给空配置选默认模型（优先上次手动选择的），保留暂时不可用的旧选择及其参数。
    if (!data.value.model) {
      const choice = findNodeModel(models.value, modelMemory.get()) ?? modelGroups.value[0]?.models[0];
      data.value.model = choice ? getNodeModelKey(choice) : "";
    }
  }).finally(() => {
    modelsLoading.value = false;
    modelsRequest = undefined;
  });
  return modelsRequest;
}

function selectModel(value: string) {
  data.value.model = value;
  if (value) modelMemory.set(value);
}

async function confirmInpaint() {
  const inpaintEditor = editor.value;
  if (!inpaintEditor || inpaintEditor.mode !== "inpaint") throw new Error("请先进入局部重绘");
  if (inpaintEditor.busy || generating.value || deleting.value || uploading.value || uploadingReference.value) return;
  if (!generationPrompt.value) throw new Error("请输入重绘提示词");
  if (refList.value.some(item => item.value === undefined)) throw new Error("引用节点暂无内容，请先补充引用内容");
  let prompt = generationPrompt.value.replace(/\{\{ref (\d+)\}\}/g, "重绘参考 $1").replace(/^参考 (\d+)：/gm, "重绘参考 $1：");
  const images = refList.value.flatMap(item => item.dataType === "IMAGE" && item.value ? [{ path: item.value.url, mimeType: item.value.mimeType }] : []);
  const imageReferences = refList.value.flatMap((item, index) => item.dataType === "IMAGE" && item.value ? [index + 1] : []);
  if (imageReferences.length) prompt += `\n重绘参考编号对应关系（前两张为原图和区域引导图）：${imageReferences.map((reference, index) => `重绘参考 ${reference} 对应第 ${index + 3} 张图`).join("；")}。`;
  await inpaintEditor.createInpaint({ prompt, images }, new AbortController().signal);
}

async function startGeneration() {
  if (uploadingReference.value) throw new Error("参考图正在上传，请等待完成");
  if (toolDialog.value?.busy) throw new Error("图片处理中，请稍后重试");
  if (cancelling.value) throw new Error("任务正在取消，请稍后重试");
  if (generating.value) throw new Error("图片正在生成，请等待完成");
  if (panorama.value?.visible) throw new Error("请先关闭全景图，再启动图片生成");
  if (uploading.value) throw new Error("图片正在替换，请等待完成");
  if (deleting.value) throw new Error("节点正在删除");
  if (lightingVisible.value) throw new Error("请先退出打光，再启动图片生成");
  if (multiAngleVisible.value) throw new Error("请先退出多角度，再启动图片生成");
  if (editor.value?.busy || editor.value?.mode === "mark") throw new Error("请先完成图片标记");
  if (editor.value?.mode === "inpaint") throw new Error("请先确认局部重绘，再到子节点生成");
  if (pendingRecovery.value) {
    generation = generationState.resume().catch(error => showNodeError(error, "图片任务复查失败"));
    return { status: "generating" };
  }
  const input = generationInput.value;
  if (!generationPrompt.value) throw new Error("请输入生成提示词");
  const references = refList.value.filter(item => !data.value.inpaint || item.dataType !== "IMAGE" || item.value?.url !== data.value.inpaint.source);
  if (references.some(item => item.value === undefined)) throw new Error("引用节点暂无内容，请先补充引用内容");
  if (!input) throw new Error("请先选择图片模型");
  const controller = new AbortController();
  const inpaintData: ImageInpaint | undefined = data.value.inpaint && JSON.parse(JSON.stringify(data.value.inpaint));
  generationController = controller;
  // ACT: 工具立即返回；任务身份先保存，卸载只停止等待，重新打开后复查。
  generation = generationState.run(async directory => {
    const [result] = inpaintData
      ? await generateInpaint({ ...JSON.parse(JSON.stringify(input)), directory }, inpaintData, controller.signal)
      : await generationState.generate("image", { ...input, directory }, controller.signal);
    controller.signal.throwIfAborted();
    if (!result) throw new Error("供应商未返回图片");
    outputs.value.image = { dataType: "IMAGE", value: { url: result.path, mimeType: result.mimeType } };
  })
    .catch((error) => showNodeError(error, "图片生成失败"))
    .finally(() => {
      generationController = undefined;
    });
  return { status: "generating" };
}

nodeEvent.on("save", (reason) => {
  if (reason === "reload" && (generating.value || uploading.value || deleting.value || editor.value?.busy || lighting.value?.generating || multiAngle.value?.generating || panorama.value?.busy)) throw new Error("图片处理中，请完成后再刷新节点");
});
nodeEvent.on("delete", async () => {
  if (uploading.value || lighting.value?.generating || multiAngle.value?.generating || panorama.value?.busy || (editor.value?.busy && !generating.value)) throw new Error("图片处理中，请稍后删除节点");
  deleting.value = true;
  try {
    await generationState.cancel(false);
    await generation;
    await files.removeNodeFiles();
  } finally {
    deleting.value = false;
  }
});

async function resizeImage(event: Event) {
  const image = event.currentTarget as HTMLImageElement;
  if (!image.naturalWidth || !image.naturalHeight) return;
  imageAspect.value = image.naturalWidth / image.naturalHeight;
  await nextTick();
  updateNodeInternals();
}

function openTool(choice: MediaToolSelection) {
  if (toolsDisabled.value || toolDialog.value?.busy || !outputFile.value) return;
  editor.value?.cancel();
  lightingVisible.value = false;
  multiAngleVisible.value = false;
  toolDialog.value?.open(choice);
}

function openPanorama() {
  editor.value?.cancel();
  lightingVisible.value = false;
  multiAngleVisible.value = false;
}

function openLighting() {
  if (generating.value || deleting.value || uploading.value || editor.value?.busy || lighting.value?.generating || multiAngle.value?.generating || panorama.value?.busy || gridSplit.value?.splitting || !previewUrl.value) return;
  editor.value?.cancel();
  multiAngleVisible.value = false;
  lightingVisible.value = true;
}

function openMultiAngle() {
  if (generating.value || deleting.value || uploading.value || editor.value?.busy || lighting.value?.generating || multiAngle.value?.generating || panorama.value?.busy || gridSplit.value?.splitting || !previewUrl.value) return;
  editor.value?.cancel();
  lightingVisible.value = false;
  multiAngleVisible.value = true;
}

function startEditor(mode: "inpaint" | "mark") {
  if (generating.value || deleting.value || uploading.value || editor.value?.busy || lighting.value?.generating || multiAngle.value?.generating || panorama.value?.busy || gridSplit.value?.splitting) return;
  lightingVisible.value = false;
  multiAngleVisible.value = false;
  editor.value?.start(mode);
}

function getConfig() {
  return {
    config: {
      providerId: selectedModel.value?.providerId ?? "",
      modelId: selectedModel.value?.modelId ?? "",
      size: data.value.size,
      ratio: data.value.ratio,
      other: { ...data.value.other },
    },
    models: models.value,
  };
}

nodeTools.register({
  name: "getConfig",
  description: "读取此图片生成节点的当前模型、分辨率、比例、自定义配置 other 及可选图片模型能力，models 中的 rules 声明自定义字段，不含密钥；未声明分辨率或比例时分别使用 2K、16:9",
  parameters: z.strictObject({}),
  async execute(_args, { signal }) {
    signal?.throwIfAborted();
    await loadModels();
    signal?.throwIfAborted();
    return getConfig();
  },
});

nodeTools.register({
  name: "setConfig",
  description: "修改此图片生成节点的模型、分辨率、比例或自定义配置 other；先用 getConfig 查询可选能力，providerId 与 modelId 必须同时提供；other 按目标模型 rules 的 field 和值要求填写，仅更新传入字段，其余保留，切换模型时使用新模型默认值；不修改提示词、不启动生成",
  parameters: z.strictObject({
    providerId: z.string().min(1).optional(),
    modelId: z.string().min(1).optional(),
    size: z.string().min(1).optional(),
    ratio: z.string().min(1).optional(),
    other: z.record(z.string(), z.json()).optional(),
  }).refine((args) => (args.providerId === undefined) === (args.modelId === undefined), "providerId 与 modelId 必须同时提供"),
  async execute(args, { signal }) {
    signal?.throwIfAborted();
    if (generating.value || deleting.value) throw new Error("节点正在生成或删除，请稍后修改配置");
    await loadModels();
    signal?.throwIfAborted();
    if (generating.value || deleting.value) throw new Error("节点正在生成或删除，请稍后修改配置");
    const choice = args.modelId === undefined ? selectedModel.value
      : findNodeModel(models.value, { providerId: args.providerId ?? "", modelId: args.modelId });
    if (!choice) throw new Error("请选择 getConfig 返回的有效图片模型");
    const sizes = choice.imageSizes?.length ? choice.imageSizes : ["2K"];
    const ratios = choice.imageRatios?.length ? choice.imageRatios : ["16:9"];
    if (args.size !== undefined && !sizes.includes(args.size)) throw new Error(`当前模型不支持分辨率 ${args.size}，可选：${sizes.join("、")}`);
    if (args.ratio !== undefined && !ratios.includes(args.ratio)) throw new Error(`当前模型不支持比例 ${args.ratio}，可选：${ratios.join("、")}`);
    const other = getModelFormValues(choice, choice === selectedModel.value ? data.value.other : {}, args.other);
    data.value.model = getNodeModelKey(choice);
    if (args.size !== undefined) data.value.size = args.size;
    if (args.ratio !== undefined) data.value.ratio = args.ratio;
    data.value.other = other;
    return getConfig();
  },
});

nodeTools.register({
  name: "setPrompt",
  description: "修改此节点的普通图片生成提示词，仅接收 prompt，支持 {{ref 1}} 等参考标记；分辨率 size、比例 ratio 等配置须先用 node:getConfig 查询能力，再单独调用 node:setConfig；不修改局部重绘提示词，不启动生成",
  parameters: z.strictObject({ prompt: z.string() }),
  execute({ prompt: value }) {
    if (deleting.value) throw new Error("节点正在删除，请稍后修改");
    data.value.prompt = value;
    data.value.promptModel = value.split("\n").map((text) => [{ type: "Write", text }]);
    return { prompt: value };
  },
});

nodeTools.register({
  name: "generateImage",
  description: "启动此节点的后台普通图片生成，使用普通生成提示词、模型、分辨率、比例和参考图片；局部重绘模式下须先退出；立即返回已开始，用 getGenerationStatus 查询完成结果，cancelGeneration 停止生成",
  parameters: z.strictObject({}),
  execute(_args, { signal }) {
    signal?.throwIfAborted();
    return startGeneration();
  },
});
</script>

<style scoped lang="scss">
.imageStudio {
  width: 360px;
  :deep(.titleBar) { padding: 0 3px 6px; gap: 5px; font-size: 12px; color: var(--el-text-color-secondary); }
  :deep(.contentCard) { border-radius: 10px; background: var(--el-fill-color-light); }
  :deep(.contentCard > .el-card__body) { padding: 0 !important; }
  :deep(.topSlot) { bottom: calc(100% + 36px); }
  :deep(.mediaToolbar) { border-radius: 12px; background: var(--el-bg-color-overlay); box-shadow: 0 6px 20px #0002;
    > .el-card__body { padding: 4px !important; }
    .el-button { height: 28px; min-width: 28px; padding: 0 7px; font-size: 12px; }
    .el-button.is-disabled { opacity: .42; }
    .el-dropdown { font-size: 12px; }
  }
  :deep(.el-loading-mask) { border-radius: 10px; background: color-mix(in srgb, var(--el-fill-color-light) 94%, transparent); }
  :deep(.el-loading-spinner .el-loading-text) { color: var(--el-text-color-regular); font-size: 12px; }
}
.panoramaButton { width: 100%; justify-content: flex-start; }
.creationPanel {
  padding: 6px; border: 1px solid var(--el-border-color-lighter); border-radius: 22px; background: var(--el-bg-color-overlay); box-shadow: 0 8px 28px #0002;
  .creationStrip { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; margin-bottom: 7px;
    > span { min-width: 0; }
    button { display: flex; align-items: center; gap: 10px; width: 100%; height: 46px; padding: 0 12px; border: 0; border-radius: 15px; background: var(--el-fill-color); color: var(--el-text-color-placeholder); font: inherit; font-size: 12px; cursor: not-allowed;
      svg { flex-shrink: 0; padding: 4px; border-radius: 7px; background: var(--el-fill-color-darker); }
    }
  }
}

.imageContent {
  .previewCorner { position: absolute; top: 6px; right: 6px; z-index: 2; display: flex; gap: 3px;
    :deep(.el-button) { margin: 0; min-width: 25px; width: 25px; height: 25px; padding: 4px; border-radius: 7px; background: #0007; color: #eee; font-size: 0; }
    :deep(.el-button > span:not(.el-icon)) { display: none; }
    :deep(.el-button .el-icon) { margin: 0; font-size: 14px; }
  }
  .nodeSkeleton.resized & {
    height: 100%;
    min-height: 0;
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);

    .inpaintGuide,
    .imageEmpty {
      height: 100%;
      min-height: 0;
    }

    .inpaintGuide img { height: 100%; object-fit: contain; }
  }

  position: relative;
  display: grid;
  place-items: center;
  min-height: 220px;
  overflow: hidden;
  border-radius: 9px;

  .inpaintGuide {
    position: relative;
    width: 100%;
    img { display: block; width: 100%; }
    span { position: absolute; bottom: 8px; left: 8px; padding: 4px 8px; border-radius: 4px; background: #0009; color: #fff; font-size: 12px; }
  }

  .imageEmpty {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 14px;
    min-height: 220px;
    color: var(--el-text-color-placeholder);
  }

}

.promptCard {
  border-radius: 17px;
  background: var(--el-bg-color);
  .promptSources { display: flex; align-items: center; gap: 4px; margin-bottom: 8px;
    :deep(.el-button) { margin: 0; height: 24px; padding: 0 6px; border-radius: 6px; background: var(--el-fill-color); font-size: 11px; color: var(--el-text-color-secondary); }
    :deep(.el-button.is-disabled) { color: var(--el-text-color-placeholder); }
    :deep(.el-button .el-icon) { font-size: 13px; }
    .expandPrompt { margin-left: auto; background: transparent; padding: 0 4px; }
  }
  :deep(.promptInputWrap) { margin: 10px 2px 0; }
  :deep(.chat-rich-text > [contenteditable]) { min-height: 78px; max-height: 240px; overflow-y: auto; font-size: 13px; line-height: 1.65; }
  .promptMeta { margin: 3px 0 6px; text-align: right; color: var(--el-text-color-placeholder); font-size: 11px; font-variant-numeric: tabular-nums; }
  .inpaintInfo { margin-bottom: 8px; }
  .promptFooter {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 6px;
    flex-wrap: wrap;

    .modelSelect {
      width: 180px;
      min-width: 0;

      &:deep(.el-select__wrapper) {
        gap: 6px;
        padding: 0;
        box-shadow: none;
        background: transparent;
        font-size: 12px;
      }
    }

    .confirmButton { margin-left: auto; }

    .generationActions {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-left: auto;

      .sendButton {
        width: 38px;
        height: 32px;
        margin-left: 0;
        padding: 0;
        border-radius: 10px;
        --el-button-bg-color: var(--el-text-color-primary);
        --el-button-border-color: transparent;
        --el-button-text-color: var(--el-bg-color);
        --el-button-hover-bg-color: var(--el-text-color-regular);
        --el-button-hover-border-color: transparent;
        --el-button-hover-text-color: var(--el-bg-color);
      }
    }
  }
}
</style>

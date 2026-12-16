<template>
  <nodeSkeleton
    v-bind="nodeProps"
    plusHandles
    flushMedia
    class="videoStudio mediaStudio"
    :titleDetail="resolution"
    :processing="uploading || uploadingReference"
    :progressSize="generationCard?.size"
    v-model:bottomVisible="node.selected"
    :topVisible="node.selected"
    topWidth="max-content"
    :downloadUrl="previewUrl"
    :downloadName="outputFile?.url.split(/[\\/]/).at(-1)"
    @fullscreen="player?.enterFullscreen()"
    :bottomWidth="654"
    :mediaAspect="displayUrl ? videoAspect : 0">
    <template #progress="{ readOnly }">
      <mediaGenerationCard v-if="generationCard" :state="generationCard" :selected="node.selected" :readOnly="readOnly" />
    </template>
    <template #topActions>
      <el-button v-if="currentXyqResult?.stage === 'draft'" text :disabled="generating || deleting || uploading || pendingRecovery || cancelling || actions?.processing || !currentXyqResult.draftTaskId || currentXyqResult.draft === false || !draftFinalModel" title="手动提交单独计费的成片任务，继承当前样片" aria-label="手动转成片" @click.stop="startDraftFinal().catch(error => showNodeError(error, '样片转成片失败'))">转成片（单独计费）</el-button>
      <el-button :icon="IconMovie" text :disabled="!outputFile || generating || deleting || uploading || actions?.processing || actions?.creatingAnalysis" @click.stop="actions?.createRetake()">片段重拍</el-button>
      <el-button :icon="IconMusic" text :disabled="!outputFile || generating || deleting || uploading || actions?.processing" @click.stop="actions?.open('extractAudio')">提取声音</el-button>
      <el-button :icon="IconMovie" text :loading="actions?.creatingAnalysis" :disabled="!outputFile || generating || deleting || uploading || actions?.processing || actions?.creatingAnalysis" @click.stop="actions?.createFrameAnalysis()">逐帧拉片</el-button>
      <el-dropdown trigger="click" placement="bottom-start" :disabled="!outputFile || generating || deleting || uploading || actions?.processing" @command="actions?.open($event)">
        <el-button :icon="IconScissors" text :disabled="!outputFile || generating || deleting || uploading || actions?.processing">剪辑<icon-chevron-down :size="12" /></el-button>
        <template #dropdown><el-dropdown-menu><el-dropdown-item command="separate" :icon="IconLayersSubtract">分离音视频</el-dropdown-item><el-dropdown-item command="trim" :icon="IconScissors">截取片段</el-dropdown-item></el-dropdown-menu></template>
      </el-dropdown>
      <span title="深度动作捕捉：暂未支持"><el-button text disabled :icon="IconUserScan">动作捕捉</el-button></span>
      <span title="多语种翻配：暂未支持"><el-button text disabled :icon="IconWorld">多语种翻配</el-button></span>
      <mediaToolMenu ref="toolMenu" :tools="actions?.tools ?? []" :source="outputFile" sourceKind="video" :importSource="setVideoFile" :disabled="generating || deleting || uploading || actions?.processing || actions?.creatingAnalysis || player?.capturing" @select="actions?.openTool($event)" />
    </template>
    <template #topRightActions>
      <el-dropdown trigger="click" placement="bottom-end" :disabled="actions?.processing || !player?.ready || player?.capturing || generating || deleting || uploading" @command="player?.captureFrame($event)">
        <el-button :icon="IconPhotoScan" :loading="player?.capturing" :disabled="actions?.processing || !player?.ready || player?.capturing || generating || deleting || uploading" text title="截帧：当前帧、首帧或尾帧" aria-label="截帧">截帧</el-button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item command="current" :icon="IconPhotoScan">截取当前帧</el-dropdown-item>
            <el-dropdown-item command="first" :icon="IconPlayerSkipBack">截取首帧</el-dropdown-item>
            <el-dropdown-item command="last" :icon="IconPlayerSkipForward">截取尾帧</el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
    </template>
    <mediaNodePreview v-model:resolution="resolution" :src="displayUrl" class="videoContent nopan">
      <div v-if="node.selected" class="previewCorner nodrag" @pointerdown.stop @mousedown.stop @dblclick.stop>
        <el-button :icon="IconTransfer" :loading="uploading" :disabled="actions?.processing || generating || deleting" text circle title="替换视频" aria-label="替换视频" @click.stop="toolMenu?.replaceSource('替换视频')" />
        <mediaHistory mediaType="video" :current="outputFile" :disabled="actions?.processing || generating || deleting || uploading" @select="outputs.video = { dataType: 'VIDEO', value: $event }" />
      </div>
      <videoPlayer
        v-if="displayUrl"
        :key="displayUrl"
        ref="player"
        :src="displayUrl"
        :playRange="playRange"
        :label="previewMode === 'clip' ? '重拍选区预览' : '视频预览'"
        @ready="value => value && startPreview()"
        @loadedmetadata="resizeVideo" />
      <mediaEmpty v-else class="videoEmpty" label="暂无生成视频">
        <template #symbol><icon-player-play-filled :size="42" /></template>
        <template v-if="node.selected && !data.retake" #default>
          <button v-if="frameShortcuts.pair" type="button" :disabled="editorLocked" @click="openFramePicker(true)">
            <icon-layers-subtract :size="13" />首尾帧生视频
          </button>
          <button v-if="frameShortcuts.first" type="button" :disabled="editorLocked" @click="openFramePicker(false)">
            <icon-sparkles :size="13" />首帧生视频
          </button>
          <button v-else type="button" :disabled="editorLocked" @click="referenceFileInput?.click()">
            <icon-upload :size="13" />上传参考素材
          </button>
          <button v-if="!frameShortcuts.pair" type="button" :disabled="editorLocked" @click="toolMenu?.replaceSource('导入当前视频')">
            <icon-movie :size="13" />导入当前视频
          </button>
        </template>
      </mediaEmpty>
    </mediaNodePreview>
    <template #bottom>
      <el-dialog v-model="promptExpanded" class="videoPromptDialog mediaStudio" title="视频生成提示词"
        width="min(800px, calc(100vw - 32px))" alignCenter appendToBody :showClose="false" headerClass="guidanceHeader"
        @opened="promptEditor?.focus()" @close="promptExpanded = false" @closed="promptEditor?.focus()">
        <div ref="expandedTarget" class="videoPromptStage nodrag nopan nowheel" @pointerdown.stop @mousedown.stop @dblclick.stop @wheel.stop />
      </el-dialog>
      <teleport :to="expandedTarget || 'body'" :disabled="!promptExpanded || !expandedTarget">
      <div class="creationPanel" :class="{ guidanceExpanded: guidanceOpen }">
      <div :id="`videoGuidance-${id}`" class="creationStrip" role="group" aria-label="视频创作选项" :aria-hidden="!guidanceOpen">
        <div v-for="label in creativeOptions" :key="label" class="option" :class="{ applied: !!chosenLabel(label) }">
          <button type="button" :disabled="!guidanceOpen || editorLocked || (!plazaPicker && label !== '相机')"
            :aria-label="'选择' + label" :title="chosenLabel(label) || label" @mousedown.prevent @click.stop="activeGuide = label">
            <guideArtwork :label="label" :swatch="swatch(label)" />
            <span>{{ label }}<b v-if="chosenLabel(label)">{{ chosenLabel(label) }}</b></span>
          </button>
          <button v-if="chosenLabel(label)" type="button" class="clear" :disabled="!guidanceOpen || editorLocked" :aria-label="'清除' + label" @mousedown.prevent @click.stop="applyGuide(label)">×</button>
        </div>
      </div>
      <el-card class="promptCard" shadow="never" :bodyStyle="{ padding: '10px 12px 8px' }">
        <div class="promptSources">
          <el-button text :icon="IconPlus" :disabled="editorLocked" :loading="uploadingReference" @click="referenceFileInput?.click()">上传</el-button>
          <input ref="referenceFileInput" type="file" accept="image/*,video/*,audio/*" hidden @change="uploadReference" />
          <el-button text :icon="IconLayoutGrid" :disabled="editorLocked || !promptEditor" @mousedown.prevent @click="promptEditor?.insertText('@')">画布参考</el-button>
          <el-button text :icon="IconFolder" :disabled="editorLocked" @click="selectAssetReference().catch(error => showNodeError(error, '引用素材失败'))">素材库</el-button>
          <el-button text :icon="IconBooks" :disabled="editorLocked || !promptEditor?.libraryAvailable" @mousedown.prevent @click="promptEditor?.openLibrary()">预设提示词</el-button>
          <el-dropdown trigger="click"><el-button text :icon="IconDots" aria-label="更多创作选项">更多</el-button><template #dropdown><el-dropdown-menu><el-dropdown-item disabled>标记 · 暂未支持</el-dropdown-item><el-dropdown-item disabled>角色库 · 暂未支持</el-dropdown-item><el-dropdown-item disabled>提示词润色 · 暂未支持</el-dropdown-item><el-dropdown-item disabled>提示词翻译 · 暂未支持</el-dropdown-item></el-dropdown-menu></template></el-dropdown>
          <button
            type="button"
            class="guidanceToggle"
            title="影视指导"
            aria-label="影视指导"
            :aria-expanded="guidanceOpen"
            :aria-controls="`videoGuidance-${id}`"
            @mousedown.prevent
            @click.stop="guidanceOpen = !guidanceOpen">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">
              <path d="M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" fill="currentColor" opacity=".32" />
              <path d="m3 11-.8-4 17.6-3.6.8 4L3 11Zm3.5-5 3.7 3.3m2.5-4.5 3.7 3.3M3 15h18m-13-4-3 4m9-4-3 4m9-4-3 4" />
            </svg>
          </button>
          <el-button class="expandPrompt" text :icon="promptExpanded ? IconMinimize : IconMaximize" :disabled="!promptExpanded && !promptEditor"
            :title="promptExpanded ? '收起提示词编辑器' : '展开编辑提示词'" :aria-label="promptExpanded ? '收起提示词编辑器' : '展开编辑提示词'"
            :aria-expanded="promptExpanded" @mousedown.prevent @click.stop="promptExpanded = !promptExpanded" />
        </div>
        <div v-if="data.retake" class="retakeEditor nodrag nopan nowheel" @pointerdown.stop @mousedown.stop @dblclick.stop @keydown.stop>
          <span v-if="!sourceFile">请连接一个原视频</span>
          <span v-else-if="sourceDuration < 4">{{ sourceDuration ? '原视频不足 4 秒，无法重拍' : '等待原视频时长' }}</span>
          <template v-else>
            <div ref="track" class="retakeTrack" tabindex="0" role="group" aria-label="重拍轨道，拖动空白处添加片段，或按回车添加" @keydown.enter.self.prevent="addClip" @pointerdown.self="beginTrackDrag($event)" @pointermove="updateTrackDrag" @pointerup="finishTrackDrag" @pointercancel="cancelTrackDrag" @lostpointercapture.self="cancelTrackDrag">
              <videoFilmstrip class="trackFrames" :src="sourceUrl" :duration="sourceDuration" />
              <div v-for="item in trackClips" :key="item.saved?.start ?? 'active'" class="trackClip" :class="{ savedClip: item.saved }" :style="clipStyle(item)" :title="`${clipTime(item.start)}–${clipTime(item.start + item.length)}`"
                tabindex="0" role="group" :aria-label="`${clipTime(item.start)}，${item.length} 秒`" @pointerdown.self="beginTrackDrag($event, item)" @keydown.enter.self.prevent="item.saved && selectClip(item.saved)"
                @keydown.left.self.prevent="!item.saved && moveClip(clipStart - 0.1)" @keydown.right.self.prevent="!item.saved && moveClip(clipStart + 0.1)">
                <button type="button" class="clipPlayback" :aria-label="!item.saved && clipPlaying ? '暂停片段' : '播放片段'" :title="!item.saved && clipPlaying ? '暂停片段' : '播放片段'" :disabled="generating || deleting" @pointerdown.stop @click="playClip(item.saved)"><component :is="!item.saved && clipPlaying ? IconPlayerPause : IconPlayerPlay" :size="13" fill="currentColor" /></button>
                <strong class="rangeDuration">{{ item.length }} 秒</strong>
                <button type="button" class="clipRemove" aria-label="删除片段" title="删除片段" :disabled="generating || deleting" @pointerdown.stop @click="removeClip(item.saved)"><icon-trash :size="13" /></button>
              </div>
              <div v-if="draftClip" class="draftClip" :style="clipStyle(draftClip)" />
              <button v-for="side in data.noRetakeClips ? [] : clipSides" :key="side" type="button" role="slider" class="rangeHandle" :disabled="generating || deleting"
                :style="{ left: `${100 * (side === 'start' ? clipStart : clipEnd) / sourceDuration}%` }"
                :aria-label="side === 'start' ? '片段起点' : '片段终点'" :aria-valuenow="side === 'start' ? clipStart : clipEnd"
                :aria-valuemin="side === 'start' ? Math.max(clipBounds.left, clipEnd - maxClipLength) : clipStart + 4" :aria-valuemax="side === 'start' ? clipEnd - 4 : Math.min(clipBounds.right, clipStart + maxClipLength)"
                @pointerdown="($event.currentTarget as HTMLElement).setPointerCapture($event.pointerId)" @pointermove="dragBoundary($event, side)"
                @keydown.left.prevent="resizeClip(side, (side === 'start' ? clipStart : clipEnd) - 0.1)" @keydown.right.prevent="resizeClip(side, (side === 'start' ? clipStart : clipEnd) + 0.1)" />
            </div>
          </template>
        </div>
        <frameReferences
          ref="framePicker"
          v-if="frameRole === 'either' || optionalFirstFrame"
          :firstOnly="optionalFirstFrame"
          :items="refList"
          :assignments="data.frameReferences ?? {}"
          :choices="frameChoices"
          :disabled="generating || deleting"
          @select="(role, referenceId) => selectFrameReference(role, referenceId).catch(error => showNodeError(error, '选择帧图片失败'))"
          @asset="role => selectFrameAsset(role).catch(error => showNodeError(error, '选择帧图片失败'))"
          @remove="removeFrameReference"
          @swap="swapFrameReferences"
          @preview="setReferencePreview" />
        <referenceItem
          v-if="shownReferences.length"
          v-model="shownReferences"
          @preview="setReferencePreview"
          @videoDuration="setReferenceDuration"
          @remove="removeReference" />
        <div v-if="frameMode && frameRole !== 'either'" class="referenceHint">
          {{ frameRole === "first" ? "图片作为视频首帧" : frameRole === "last" ? "图片作为视频尾帧" : selectedMode === "startFrameOptional" ? "仅一张图片时作为尾帧；两张图片按顺序作为首帧、尾帧" : "图片引用按顺序作为首帧、尾帧" }}
        </div>
        <div v-if="currentXyqResult?.stage === 'draft'" class="xyqDraftStatus nodrag nopan" @keydown.stop>
          <strong>当前为样片</strong><span v-if="currentXyqResult.draftTaskId">样片任务 ID：<code>{{ currentXyqResult.draftTaskId }}</code></span><span v-else>服务端未返回样片任务 ID；已保留预览和原任务，暂不能转成片。</span>
        </div>
        <div v-if="selectedModel?.videoDraft" class="xyqDraftNotice">生成 {{ selectedModel.videoDraft.previewResolution }} 样片；完成后停止，转 {{ selectedModel.videoDraft.finalResolution }} 成片需单独点击上方按钮。</div>
        <promptInput v-if="!data.retake || (sourceFile && trackClips.length)" ref="promptEditor" placeholder="描述你想生成的画面，输入 @ 引用素材" :pasteImages="pasteImages" v-model="editorModel" :text="data.retake ? combinedPromptText : data.prompt" @update:text="value => { if (!data.retake) data.prompt = value; }" :references="promptReferences" :materials="materialMentions" :selectMaterial="selectMaterialReference" :selectFirstFrame="selectNamedFirstFrame" :setDuration="selectPromptDuration" :selectAsset="selectAssetReference" libraryKind="video" :libraryLabel="node.data.label || '视频生成提示词'" resolveNamedReferences :fillHeight="promptExpanded" hideControls />
        <div v-if="promptCharacterCount || guideText" class="promptMeta">
          <button v-if="guideText" type="button" @click.stop="activeGuide = '预览'">影视指导 · {{ guideCount }}　查看生成提示词</button>
          总字数 {{ promptCharacterCount }}
        </div>
        <div class="promptFooter">
          <modelSelect
            media
            :quote="mediaQuote"
            :showXyqSetup="!data.retake"
            :loadLibTv="!data.retake && !models.some(item => item.providerId === 'libtvMcp')"
            :groups="modelGroups"
            :modelValue="selectedModel ? data.model : ''"
            class="modelSelect"
            :loading="modelsLoading"
            :disabled="generating || deleting"
            :placeholder="data.model && !modelsLoading ? '模型不可用' : '选择模型'"
            aria-label="生成模型"
            noDataText="请先在设置中添加视频模型"
            @update:modelValue="selectModel"
            @visibleChange="(visible: boolean) => visible && loadModels().catch((error) => showNodeError(error, '模型读取失败'))">
            <template v-if="!selectedModel" #prefix><icon-sparkles :size="17" /></template>
          </modelSelect>
          <generationSettings
            v-model:duration="data.duration"
            v-model:resolution="data.resolution"
            v-model:ratio="data.ratio"
            v-model:mode="data.mode"
            v-model:generateAudio="data.generateAudio"
            v-model:other="data.other"
            :ratios="ratioOptions"
            :retake="data.retake"
            :model="selectedModel"
            :matchingModes="selectableModes"
            :disabled="generating || deleting || !selectedModel" />
          <div class="generationActions">
            <mediaPrice v-if="!generationCard && priceInput" :quote="mediaQuote" />
            <mediaGenerationButton
              :running="!!generationCard"
              :pendingRecovery="pendingRecovery"
              @stopWaiting="generationState.stopWaiting"
              :action="data.retake ? '重拍所选片段' : selectedModel?.videoDraft ? '生成样片' : '生成视频'"
              :disabled="costBlocked || actions?.processing || cancelling || deleting || uploading || uploadingReference || (!generating && !pendingRecovery && (!selectedModel || (data.retake ? !retakeReady : !generationPrompt)))"
              @click="startGeneration().catch((error) => showNodeError(error, '视频生成失败'))" />
          </div>
        </div>
      </el-card>
      </div>
      </teleport>
    </template>
  </nodeSkeleton>
  <el-dialog v-if="activeGuide" :modelValue="true" :title="activeGuide === '预览' ? '生成提示词预览' : '影视指导 · ' + activeGuide"
    width="min(1020px, 94vw)" alignCenter appendToBody :showClose="false" :closeOnClickModal="false"
    headerClass="guidanceHeader" :style="{ padding: '0', background: '#171717', borderRadius: '24px', overflow: 'hidden' }" @close="activeGuide = undefined">
    <div class="guidePanel nodrag nopan nowheel" :class="{ camera: activeGuide === '相机' }" @pointerdown.stop @mousedown.stop @dblclick.stop @wheel.stop @keydown.stop @keydown.esc="activeGuide = undefined">
      <cameraPicker v-if="activeGuide === '相机'" :initial="data.guidance?.相机" @choose="value => applyGuide('相机', value)" @close="activeGuide = undefined" />
      <div v-else-if="activeGuide === '预览'" class="review">
        <header>生成提示词预览<button @click="activeGuide = undefined">关闭</button></header>
        <pre>{{ previewText }}</pre>
        <footer><button :disabled="editorLocked" @click="clearGuidance">清空影视指导</button></footer>
      </div>
      <component v-else-if="activeGuide" :is="plazaPicker" :kind="activeGuide" expanded :picker="{ id: data.guidance?.[activeGuide]?.id }"
        @choose="choosePreset" @close="activeGuide = undefined" />
    </div>
  </el-dialog>
  <video v-if="sourceUrl" :key="sourceUrl" hidden preload="metadata" :src="sourceUrl" @loadedmetadata="readSourceDuration" />
  <videoActions ref="actions" :file="outputFile" :src="previewUrl" :disabled="generating || deleting || uploading" />
</template>

<script setup lang="ts">
import mediaNodePreview from "@mydream/node-shared/mediaNodePreview";
import { computed, inject, nextTick, onMounted, onScopeDispose, ref, shallowRef, watch, type Component } from "vue";
import { ElDialog } from "element-plus";
import type { PlazaSelection } from "@mydream/node-shared/plazaSelection";
import { cameraLabel, guidanceText, type CameraSettings, type Guidance } from "./guidance";
import cameraPicker from "./components/cameraPicker.vue";
import { ElButton, ElCard, ElDropdown, ElDropdownMenu, ElDropdownItem } from "element-plus";
import { IconPlayerPlayFilled, IconSparkles, IconPlayerPlay, IconPlayerPause, IconTrash, IconTransfer, IconMusic, IconLayersSubtract, IconScissors, IconMovie, IconPhotoScan, IconPlayerSkipBack, IconPlayerSkipForward, IconChevronDown, IconUserScan, IconWorld, IconLayoutGrid, IconUpload, IconPlus, IconFolder, IconBooks, IconDots, IconMaximize, IconMinimize } from "@tabler/icons-vue";
import { findNodeModel, getNodeModelIdentity, getNodeModelKey, nodeSkeleton, nodeTools, useNode, useNodeModelMemory, useNodeModelSelection, z, type NodeMediaModel, type NodeMediaResult, type NodeVideoRequest, type NodeHandle } from "@mydream/nodes-scaffold/runtime";
import { groupNodeModels } from "@mydream/node-shared/groupNodeModels";
import { getVideoModeRatios } from "@mydream/providers";
import modelSelect from "@mydream/node-shared/modelSelect";
import { showNodeError } from "@mydream/node-shared/showNodeError";
import { useNodeGeneration, type NodeGenerationTask } from "@mydream/node-shared/useNodeGeneration";
import { useNodePersistence } from "@mydream/nodes-scaffold/nodeDocument";
import { getModelFormValues, useModelForm } from "@mydream/node-shared/useModelForm";
import { useNodeReferences, useReferenceUpload } from "@mydream/node-shared/useNodeReferences";
import { getPromptText } from "@mydream/node-shared/promptText";
import promptInput from "@mydream/node-shared/promptInput";
import videoPlayer from "@mydream/node-video/videoPlayer";
import videoFilmstrip from "@mydream/node-video/videoFilmstrip";
import { processVideo, spliceVideo } from "@mydream/node-video/videoProcessing";
import { getMediaMimeType } from "@mydream/node-shared/mediaTypes";
import mediaToolMenu from "@mydream/node-shared/mediaToolMenu";
import videoActions from "@mydream/node-video/videoActions";
import referenceItem from "@mydream/node-shared/referenceItem";
import mediaHistory from "@mydream/node-shared/mediaHistory";
import { mediaGenerationButton, mediaGenerationCard } from "@mydream/node-shared/mediaStudio";
import mediaEmpty from "@mydream/node-shared/mediaEmpty";
import guideArtwork from "@mydream/node-shared/guideArtwork";
import mediaPrice from "@mydream/node-shared/mediaPrice";
import { useMediaPrice } from "@mydream/node-shared/useMediaPrice";
import generationSettings from "./components/generationSettings.vue";
import frameReferences from "./components/frameReferences.vue";

defineOptions({
  inheritAttrs: false,
  icon: IconPlayerPlayFilled,
  handles: [
    { id: "in", type: "target", dataType: ["IMAGE", "VIDEO", "AUDIO", "STRING"], label: "图片、视频、音频、文本输入" },
    { id: "video", type: "source", dataType: "VIDEO", label: "视频输出" },
  ] satisfies NodeHandle[],
});
const { id, node, nodeProps, nodeEvent, outputs, files, ai, ffmpeg, updateNodeInternals } = useNode({
  label: "视频生成",
  onModelsChanged: () => void refreshProviderModels(),
});
type PromptModel = NonNullable<InstanceType<typeof promptInput>["$props"]["modelValue"]>;
type FrameRole = "first" | "last";
type FrameAssignments = Partial<Record<FrameRole, string | null>>;
type RetakeClip = { id: string; start: number; length: number; prompt: string; promptModel: PromptModel; initialized?: boolean };
// duration 为提交时四舍五入后的整秒时长，拼接时据此拉伸回选区时长；旧任务没有该字段则不拉伸。
type RetakeRecovery = { source: string; start: number; end: number; duration?: number };
const xyqId = z.string().regex(/^[a-zA-Z0-9_-]{1,256}$/);
const xyqDraftInfoSchema = z.object({ stage: z.enum(["draft", "final"]), sourceJobId: z.uuid(), modelId: z.string().min(1).max(256), threadId: xyqId, runId: xyqId, draftTaskId: xyqId.optional(), draft: z.boolean().optional() });
type XyqDraftInfo = z.infer<typeof xyqDraftInfoSchema>;
const xyqDraftTaskSchema = z.object({ xyqJobId: z.uuid(), stage: z.enum(["draft", "final"]), threadId: xyqId, runId: xyqId,
  draftOutputs: z.array(z.object({ index: z.number().int().min(0).max(19), draftTaskId: xyqId.optional(), draft: z.boolean().optional() })).max(20) });
const isRetakeTime = (tag: PromptModel[number][number]) => tag.type === "Custom" && tag.html.startsWith('<span class="retakeTime">');
const data = computed(() => node.data as { guidance?: Guidance; retake?: boolean; retakeClipId?: string; noRetakeClips?: boolean; otherClips?: RetakeClip[]; retakePromptInitialized?: boolean; clipStart?: number; clipLength?: number; prompt: string; promptModel: PromptModel; model: string; duration?: number; resolution: string; ratio: string; mode: string; frameReferences?: FrameAssignments; generateAudio: boolean; other: Record<string, unknown>; xyqDrafts?: Record<string, XyqDraftInfo> });
const nodePersistence = useNodePersistence();
const promptEditor = ref<InstanceType<typeof promptInput>>();
const referenceFileInput = ref<HTMLInputElement>();
const editorLocked = computed(() => generating.value || deleting.value || uploading.value || uploadingReference.value || !!actions.value?.processing);
const promptCharacterCount = computed(() => Array.from(data.value.retake ? combinedPromptText.value : data.value.prompt).length);
const expandedTarget = ref<HTMLElement>();
const promptExpanded = ref(false);
const inlineGuidance = ref(false);
const expandedGuidance = ref(true);
const guidanceOpen = computed({
  get: () => promptExpanded.value ? expandedGuidance.value : inlineGuidance.value,
  set: value => { (promptExpanded.value ? expandedGuidance : inlineGuidance).value = value; },
});
watch(() => node.selected, selected => { if (!selected) promptExpanded.value = false; });
const creativeOptions = ["风格", "配色", "构图", "节奏", "相机"] as const;
const plazaPicker = inject<Component | undefined>("plazaPicker", undefined);
const activeGuide = ref<keyof Guidance | "预览">();
const guideText = computed(() => guidanceText(data.value.guidance));
const guideCount = computed(() => creativeOptions.filter(label => chosenLabel(label)).length);
function chosenLabel(key: keyof Guidance) {
  return key === "相机" ? cameraLabel(data.value.guidance?.相机) : data.value.guidance?.[key]?.title;
}
function swatch(key: keyof Guidance) {
  const colors = key !== "相机" && data.value.guidance?.[key]?.colors;
  if (colors && colors.length > 1 && colors.every(c => /^#[0-9a-f]{6}$/i.test(c))) return { background: "linear-gradient(120deg," + colors.join(",") + ")" };
}
function choosePreset(value: PlazaSelection) {
  const key = activeGuide.value;
  if (key && key !== "相机" && key !== "预览") applyGuide(key, value);
}
function applyGuide(key: keyof Guidance, value?: PlazaSelection | CameraSettings) {
  if (editorLocked.value) return;
  const next = { ...data.value.guidance };
  if (value && key === "相机" && !("id" in value)) next.相机 = value;
  else if (value && key !== "相机" && "id" in value) next[key] = value;
  else delete next[key];
  if (Object.keys(next).length) data.value.guidance = next;
  else delete data.value.guidance;
  activeGuide.value = undefined;
}
function clearGuidance() {
  if (editorLocked.value) return;
  delete data.value.guidance;
  activeGuide.value = undefined;
}

async function uploadReference(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file || editorLocked.value) return;
  try { await addReferences([file]); }
  catch (error) { if (!disposed) showNodeError(error, "上传参考素材失败"); }
}
if (data.value.retake) {
  data.value.retakeClipId ??= crypto.randomUUID();
  // 旧节点用 duration 记录当前片段长度；现在片段精确到 0.1 秒，duration 只表示提交给模型的时长。
  data.value.clipLength ??= data.value.duration ?? 4;
  for (const clip of data.value.otherClips ?? []) clip.id ??= crypto.randomUUID();
}
data.value.prompt ??= "";
data.value.promptModel ??= [];
data.value.model ??= "";
data.value.resolution ??= "";
data.value.mode ??= "";
data.value.generateAudio ??= true;
data.value.ratio ??= "9:16";
data.value.other ??= {};
const { refList, referenceMentions, materialMentions, selectMaterialReference, selectAssetReference, setReferencePreview, removeReference } = useNodeReferences();
const { uploadingReference, addReferences } = useReferenceUpload("video", (): boolean => editorLocked.value);
const models = shallowRef<NodeMediaModel[]>([]);
const modelsLoading = ref(false);
const uploading = ref(false);
const toolMenu = ref<InstanceType<typeof mediaToolMenu>>();
let disposed = false;
const deleting = ref(false);
const player = ref<InstanceType<typeof videoPlayer>>();
const actions = ref<InstanceType<typeof videoActions>>();
const videoAspect = ref(0);
const resolution = ref("");
const sourceFile = computed(() => {
  if (!data.value.retake) return;
  const videos = refList.value.filter(item => item.dataType === "VIDEO");
  const source = videos.length === 1 ? videos[0] : undefined;
  return source?.dataType === "VIDEO" ? source.value : undefined;
});
const sourceUrl = files.useFileUrl(sourceFile, error => showNodeError(error, "原视频读取失败"));
const sourceDuration = ref(0);
const sourceAspect = ref(0);
watch(sourceUrl, () => { sourceDuration.value = 0; sourceAspect.value = 0; }, { flush: "sync" });
function readSourceDuration(event: Event) {
  const video = event.currentTarget as HTMLVideoElement;
  if (video.getAttribute("src") !== sourceUrl.value) return;
  if (Number.isFinite(video.duration)) sourceDuration.value = video.duration;
  if (video.videoWidth && video.videoHeight) sourceAspect.value = video.videoWidth / video.videoHeight;
}
// 重拍的原视频由上方轨道展示和截取，提交的是选中片段，不作为参考素材列出。
const shownReferences = computed({
  get: () => refList.value.filter(item => !hiddenReference(item)),
  set: value => { refList.value = [...refList.value.filter(hiddenReference), ...value]; },
});
function referenceId(item: { source: string; sourceHandle: string }) {
  return encodeURIComponent(JSON.stringify([item.source, item.sourceHandle]));
}
function hiddenReference(item: typeof refList.value[number]) {
  return data.value.retake && item.dataType === "VIDEO" || item.dataType === "IMAGE" && (frameRole.value === "either" && Object.values(data.value.frameReferences ?? {}).includes(referenceId(item)) || optionalFirstFrame.value && data.value.frameReferences?.first === referenceId(item));
}
const clipLength = computed(() => data.value.clipLength ?? 4);
const tenth = (value: number) => Math.round(value * 10) / 10;
const floorTenth = (value: number) => Math.floor(value * 10 + 0.000001) / 10;
const otherClips = computed(() => data.value.otherClips ?? []);
const clipBounds = computed(() => {
  const start = data.value.clipStart ?? 0;
  let left = 0;
  let right = sourceDuration.value;
  for (const clip of otherClips.value) {
    if (clip.start < start) left = Math.max(left, clip.start + clip.length);
    else right = Math.min(right, clip.start);
  }
  return { left, right };
});
const clipStart = computed(() => Math.max(clipBounds.value.left, Math.min(clipBounds.value.right - clipLength.value, Number(data.value.clipStart) || 0)));
const clipEnd = computed(() => Number((clipStart.value + clipLength.value).toFixed(1)));
const clipReady = computed(() => !data.value.noRetakeClips && !!sourceFile.value && clipLength.value >= 4 && clipLength.value <= 30 && clipEnd.value <= clipBounds.value.right);
type TrackClip = { start: number; length: number; saved?: RetakeClip };
const track = ref<HTMLElement>();
const trackClips = computed<(TrackClip & { id: string })[]>(() => !data.value.retake || data.value.noRetakeClips ? [] : [
  ...otherClips.value.map(saved => ({ id: saved.id, start: saved.start, length: saved.length, saved })),
  { id: data.value.retakeClipId!, start: clipStart.value, length: clipLength.value },
].sort((left, right) => left.start - right.start));
const promptSections = computed(() => trackClips.value.map(clip => clip.saved ?? data.value));
const combinedPromptText = computed(() => promptSections.value.map(section => section.prompt).join("\n"));
// 每个片段一个任务，时间标签后的文字归该片段；只有时间标签视为未填写。
const retakeReady = computed(() => !!sourceFile.value && trackClips.value.length > 0 && trackClips.value.every((clip, index) =>
  clip.length >= 4 && clip.length <= 30 && clip.start + clip.length <= sourceDuration.value + 0.05
  && !!getPromptText(sectionLines(promptSections.value[index]!).map(line => line.filter(tag => !isRetakeTime(tag)))).trim()));
function sectionLines(section: Pick<RetakeClip, "promptModel" | "prompt">): PromptModel {
  return section.promptModel.length ? section.promptModel : section.prompt.split("\n").map(text => [{ type: "Write", text }]);
}
const editorModel = computed<PromptModel>({
  get: () => data.value.retake ? promptSections.value.flatMap(sectionLines) : data.value.promptModel,
  set(lines) {
    if (!data.value.retake) { data.value.promptModel = lines; return; }
    const sections = promptSections.value;
    const boundaries = [0];
    for (let index = 1; index < sections.length; index++) {
      const previous = boundaries[index - 1]!;
      const marker = sections[index]!.promptModel.flat().find(tag => tag.type === "Custom" && tag.html.startsWith('<span class="retakeTime">'));
      const position = marker?.type === "Custom" ? lines.findIndex((line, row) => row >= previous && line.some(tag => tag.type === "Custom" && tag.html === marker.html)) : -1;
      boundaries.push(position >= 0 ? position : Math.min(lines.length, previous + sectionLines(sections[index - 1]!).length));
    }
    sections.forEach((section, index) => {
      const model = lines.slice(boundaries[index], boundaries[index + 1]);
      section.promptModel = model;
      section.prompt = getPromptText(model);
    });
  },
});
const gaps = computed(() => {
  const available: { left: number; right: number }[] = [];
  let left = 0;
  for (const clip of trackClips.value) {
    if (clip.start >= left + 4) available.push({ left, right: clip.start });
    left = Number((clip.start + clip.length).toFixed(1));
  }
  if (sourceDuration.value >= left + 4) available.push({ left, right: sourceDuration.value });
  return available;
});
function clipStyle(clip: TrackClip) {
  return { left: `${100 * clip.start / sourceDuration.value}%`, width: `${100 * clip.length / sourceDuration.value}%` };
}
function selectClip(clip: RetakeClip, keepCurrent = true) {
  if (generating.value || deleting.value) return;
  const remaining = otherClips.value.filter(item => item !== clip);
  if (keepCurrent && !data.value.noRetakeClips) remaining.push({ id: data.value.retakeClipId!, start: clipStart.value, length: clipLength.value, prompt: data.value.prompt, promptModel: data.value.promptModel, initialized: data.value.retakePromptInitialized });
  data.value.retakeClipId = clip.id;
  data.value.noRetakeClips = false;
  data.value.otherClips = remaining.sort((left, right) => left.start - right.start);
  data.value.clipStart = clip.start;
  data.value.clipLength = clip.length;
  data.value.prompt = clip.prompt;
  data.value.promptModel = clip.promptModel;
  data.value.retakePromptInitialized = clip.initialized;
  inspectBoundary(clipStart.value);
}
function addClip() {
  const gap = gaps.value[0];
  if (gap) insertClip(gap.left, 4);
}
function insertClip(start: number, length: number) {
  if (trackClips.value.length < 5 && gaps.value.some(gap => start >= gap.left && start + length <= gap.right + 0.000001)) selectClip({ id: crypto.randomUUID(), start, length, prompt: "", promptModel: [] });
}
function removeClip(saved?: RetakeClip) {
  if (generating.value || deleting.value) return;
  if (saved) data.value.otherClips = otherClips.value.filter(clip => clip !== saved);
  else if (otherClips.value[0]) selectClip(otherClips.value[0], false);
  else {
    player.value?.pause();
    pendingPreview = undefined;
    previewMode.value = "full";
    data.value.noRetakeClips = true;
    data.value.prompt = "";
    data.value.promptModel = [];
    data.value.retakePromptInitialized = false;
  }
}
function playClip(saved?: RetakeClip) {
  if (!saved) return togglePreview("clip");
  selectClip(saved);
  pendingPreview = { time: clipStart.value, play: true };
  return startPreview();
}
let drag: { id: number; x: number; anchor: number; left: number; right: number; moving?: number } | undefined;
const draftClip = ref<TrackClip>();
function beginTrackDrag(event: PointerEvent, item?: TrackClip) {
  const rect = track.value?.getBoundingClientRect();
  if (!track.value || !rect?.width || event.button !== 0 || !event.isPrimary || generating.value || deleting.value) return;
  const anchor = (event.clientX - rect.left) / rect.width * sourceDuration.value;
  if (item?.saved) selectClip(item.saved);
  const bounds = item ? clipBounds.value : gaps.value.find(gap => gap.left <= anchor && anchor <= gap.right);
  if (!bounds || (!item && trackClips.value.length >= 5)) return;
  drag = { id: event.pointerId, x: event.clientX, anchor, ...bounds, moving: item?.start };
  track.value.setPointerCapture(event.pointerId);
}
function updateTrackDrag(event: PointerEvent) {
  if (!drag || drag.id !== event.pointerId || !track.value || (Math.abs(event.clientX - drag.x) < 3 && !draftClip.value)) return;
  const delta = (event.clientX - drag.x) / track.value.getBoundingClientRect().width * sourceDuration.value;
  if (drag.moving !== undefined) { moveClip(drag.moving + delta); return; }
  const length = Math.min(maxClipLength.value, floorTenth(drag.right - drag.left), Math.max(4, tenth(Math.abs(delta))));
  const start = Math.max(drag.left, Math.min(floorTenth(drag.right - length), tenth(delta < 0 ? drag.anchor - length : drag.anchor)));
  draftClip.value = { start, length };
}
function finishTrackDrag(event: PointerEvent) {
  if (drag?.id !== event.pointerId) return;
  updateTrackDrag(event);
  if (draftClip.value) insertClip(draftClip.value.start, draftClip.value.length);
  cancelTrackDrag();
}
function cancelTrackDrag() {
  drag = undefined;
  draftClip.value = undefined;
}
watch(sourceUrl, cancelTrackDrag);
const clipSides = ["start", "end"] as const;
type ClipSide = typeof clipSides[number];
function resizeClip(side: ClipSide, boundary: number) {
  const start = clipStart.value;
  const end = clipEnd.value;
  const limit = floorTenth(side === "start" ? end - clipBounds.value.left : clipBounds.value.right - start);
  if (limit < 4) return;
  const length = Math.min(maxClipLength.value, limit, Math.max(4, tenth(side === "start" ? end - boundary : boundary - start)));
  data.value.clipStart = side === "start" ? tenth(end - length) : start;
  data.value.clipLength = length;
  inspectBoundary(side === "start" ? clipStart.value : clipEnd.value);
}
function dragBoundary(event: PointerEvent, side: ClipSide) {
  const handle = event.currentTarget as HTMLButtonElement;
  if (!handle.hasPointerCapture(event.pointerId)) return;
  const track = handle.parentElement!.getBoundingClientRect();
  if (track.width) resizeClip(side, (event.clientX - track.left) / track.width * sourceDuration.value);
}
function clipTime(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, "0")}:${(seconds % 60).toFixed(1).padStart(4, "0").replace(/\.0$/, "")}`;
}
const promptReferences = computed(() => data.value.retake ? referenceMentions.value.map(item => item.dataType === "VIDEO" ? { ...item, label: "视频1" } : item) : referenceMentions.value);
watch([clipReady, trackClips], ([ready, clips]) => {
  if (!ready) return;
  for (const { saved, start, length } of clips) {
    const target = saved ?? data.value;
    const html = `<span class="retakeTime">${clipTime(start)}-${clipTime(start + length)}</span>`;
    if (!(saved ? saved.initialized : data.value.retakePromptInitialized)) {
      if (saved) saved.initialized = true;
      else data.value.retakePromptInitialized = true;
      // 新片段的提示词只预填时间标签，后面的内容由用户填写。
      if (!target.prompt.trim() && !getPromptText(target.promptModel).trim()) {
        target.promptModel = [[{ type: "Custom", html }, { type: "Write", text: " " }]];
        target.prompt = getPromptText(target.promptModel);
      }
    }
    const timeTag = target.promptModel.flat().find(tag => tag.type === "Custom" && tag.html.startsWith('<span class="retakeTime">'));
    if (timeTag?.type === "Custom" && timeTag.html !== html) {
      timeTag.html = html;
      target.prompt = getPromptText(target.promptModel);
    }
  }
}, { immediate: true });
function moveClip(start: number) {
  if (generating.value || deleting.value) return;
  data.value.clipStart = Number(Math.max(clipBounds.value.left, Math.min(clipBounds.value.right - clipLength.value, start)).toFixed(1));
  inspectBoundary(clipStart.value);
}
let generationController: AbortController | undefined;
let generation: Promise<void> | undefined;
let modelsRequest: Promise<void> | undefined;
const selectedModel = useNodeModelSelection(models, computed({ get: () => data.value.model, set: value => { data.value.model = value; } }));
const ratioOptions = computed(() => selectedModel.value ? getRatios(selectedModel.value, selectedMode.value, data.value.duration, data.value.resolution) : []);
const modelMemory = useNodeModelMemory("video");
useModelForm(data, selectedModel);
const selectedMode = computed(() => selectedModel.value?.mode?.find((item) => JSON.stringify(item) === data.value.mode) as NodeVideoRequest["mode"]);
const frameRole = computed(() => selectedModel.value?.videoModeOptions?.find(item => JSON.stringify(item.mode) === data.value.mode)?.frameRole);
const optionalFirstFrame = computed(() => selectedModel.value?.videoModeOptions?.find(item => JSON.stringify(item.mode) === data.value.mode)?.optionalFirstFrame === true);
const frameMode = computed(() => !!frameRole.value || ["startEndRequired", "endFrameOptional", "startFrameOptional"].includes(String(selectedMode.value)));
const frameChoices = computed(() => [
  ...referenceMentions.value.filter(item => item.dataType === "IMAGE").map(item => ({ id: item.id, name: item.label || item.name, disabled: false })),
  ...materialMentions.value.filter(item => item.dataType === "IMAGE").map(item => ({ id: item.id, name: item.name, disabled: item.disabled })),
]);
// 槽位绑定来源 ID，调整引用顺序不会改变首尾用途；新接入的图片填入空槽。
watch([frameRole, optionalFirstFrame, refList], () => {
  if (frameRole.value !== "either" && !optionalFirstFrame.value) return;
  const images = refList.value.filter(item => item.dataType === "IMAGE").map(referenceId);
  const next: FrameAssignments = { ...data.value.frameReferences };
  for (const role of ["first", "last"] as const) if (next[role] && !images.includes(next[role]!)) next[role] = null;
  if (optionalFirstFrame.value) {
    // 全能参考只显式锁定首帧；连接普通参考图不自动改变其用途。
    next.last = null;
    if (JSON.stringify(next) !== JSON.stringify(data.value.frameReferences)) data.value.frameReferences = next;
    return;
  }
  for (const key of images) {
    if (Object.values(next).includes(key)) continue;
    const roles = ["first", "last"] as const;
    const role = roles.find(role => next[role] === undefined) ?? roles.find(role => !next[role]);
    if (role) next[role] = key;
  }
  if (JSON.stringify(next) !== JSON.stringify(data.value.frameReferences)) data.value.frameReferences = next;
}, { flush: "sync" });

function swapFrameReferences() {
  if (generating.value || deleting.value) return;
  const current = data.value.frameReferences;
  data.value.frameReferences = { first: current?.last ?? null, last: current?.first ?? null };
}
function removeFrameReference(role: FrameRole) {
  if (generating.value || deleting.value) return;
  if (optionalFirstFrame.value) {
    data.value.frameReferences = { first: null, last: null };
    return;
  }
  const item = refList.value.find(item => referenceId(item) === data.value.frameReferences?.[role]);
  if (item) removeReference(item);
}
async function selectFrameReference(role: FrameRole, key: string) {
  if (generating.value || deleting.value || frameRole.value !== "either" && !optionalFirstFrame.value) return;
  if (optionalFirstFrame.value && role !== "first") return;
  const connected = refList.value.some(item => referenceId(item) === key);
  const before = { ...data.value.frameReferences };
  if (!connected) await selectMaterialReference(key);
  if (disposed || generating.value || deleting.value) return;
  const item = refList.value.find(item => referenceId(item) === key && item.dataType === "IMAGE");
  if (!item) throw new Error("请选择可用的图片引用");
  const current = connected ? data.value.frameReferences ?? {} : before;
  const other = role === "first" ? "last" : "first";
  const previous = current[role];
  data.value.frameReferences = { ...current, [role]: key, [other]: current[other] === key ? previous ?? null : current[other] ?? null };
  if (!optionalFirstFrame.value && previous && previous !== key && !Object.values(data.value.frameReferences).includes(previous)) {
    const replaced = refList.value.find(item => referenceId(item) === previous);
    if (replaced) removeReference(replaced);
  }
}
async function selectFrameAsset(role: FrameRole) {
  if (generating.value || deleting.value) return;
  const selected = await selectAssetReference();
  if (selected) await selectFrameReference(role, selected.id);
}
async function selectNamedFirstFrame(key: string) {
  if (generating.value || deleting.value || data.value.retake) throw new Error("当前节点暂不能设置首帧锁定");
  await loadModels();
  if (disposed || generating.value || deleting.value) throw new Error("节点状态已变化，请重新粘贴");
  if (!frameChoices.value.some(item => item.id === key && !item.disabled)) throw new Error("首帧须使用可用的图片素材");
  const choice = selectedModel.value;
  if (!choice) throw new Error("请先选择支持首帧的视频模型");
  if (frameRole.value !== "either" && !optionalFirstFrame.value) {
    const option = choice.videoModeOptions?.find(item => item.optionalFirstFrame)
      ?? choice.videoModeOptions?.find(item => item.frameRole === "either");
    if (!option || !getMatchingModes(choice, true).some(mode => JSON.stringify(mode) === JSON.stringify(option.mode))) throw new Error("当前模型或素材组合不支持首帧锁定，请先选择兼容模式");
    data.value.mode = JSON.stringify(option.mode);
  }
  await selectFrameReference("first", key);
  if (data.value.frameReferences?.first !== key) throw new Error("首帧槽位未设置成功，请重新选择");
  return referenceMentions.value.find(item => item.id === key);
}
async function selectPromptDuration(seconds: number) {
  if (generating.value || deleting.value || data.value.retake) throw new Error("当前节点暂不能设置生成时长");
  await loadModels();
  if (disposed || generating.value || deleting.value || data.value.retake) throw new Error("节点状态已变化，请重新粘贴");
  const choice = selectedModel.value;
  if (!choice) throw new Error("请先选择视频模型");
  const durations = getDurations(choice);
  const duration = durations.find(value => Math.abs(value - seconds) < 0.000001);
  if (duration === undefined) throw new Error(`当前模型不支持 ${seconds} 秒，可选：${durations.join("、") || "无固定档位，请手动配置"}`);
  data.value.duration = duration;
}
const mediaCounts = computed(() => ({
  image: refList.value.filter((item) => item.dataType === "IMAGE").length,
  video: refList.value.filter((item) => item.dataType === "VIDEO").length,
  audio: refList.value.filter((item) => item.dataType === "AUDIO").length,
}));
const matchingModes = computed(() => getMatchingModes(selectedModel.value));
const selectableModes = computed(() => getMatchingModes(selectedModel.value, true));
const framePicker = ref<InstanceType<typeof frameReferences>>();
// 有引用时沿用当前模式，避免打开快捷入口就改变已有素材的用途。
const frameShortcuts = computed(() => {
  const available = selectedModel.value?.videoModeOptions?.filter(option => {
    const mode = JSON.stringify(option.mode);
    return (!refList.value.length || mode === data.value.mode)
      && selectableModes.value.some(item => JSON.stringify(item) === mode);
  });
  const pair = available?.find(option => option.frameRole === "either");
  return { pair, first: available?.find(option => option.optionalFirstFrame) ?? pair };
});
async function openFramePicker(pair: boolean) {
  const option = pair ? frameShortcuts.value.pair : frameShortcuts.value.first;
  if (!option || editorLocked.value || data.value.retake) return;
  data.value.mode = JSON.stringify(option.mode);
  await nextTick();
  framePicker.value?.openPicker(pair && data.value.frameReferences?.first ? "last" : "first");
}

function pasteImages(images: File[]) {
  return addReferences(images, () => {
    const choice = selectedModel.value;
    if (!choice) throw new Error("请先选择支持普通参考图的视频模型");
    if (frameMode.value || selectedMode.value === "singleImage") throw new Error("当前模式可能将图片作为首尾帧，请先切换到全能参考或多图参考");
    const counts = { ...mediaCounts.value, image: mediaCounts.value.image + images.length };
    const modes = getMatchingModes(choice, false, counts);
    if (!modes.some(Array.isArray)) throw new Error("当前模型不支持这组普通参考素材，请检查参考图数量或切换模型");
    if (Array.isArray(selectedMode.value) && !modes.includes(selectedMode.value)) throw new Error("超出当前参考模式的素材限制，请减少图片或切换模式");
  });
}

function getMatchingModes(choice?: NodeMediaModel, preparing = false, counts = mediaCounts.value) {
  return (choice?.mode ?? []).filter((mode) => {
    const { image, video, audio } = counts;
    const option = choice?.videoModeOptions?.find(item => JSON.stringify(item.mode) === JSON.stringify(mode));
    if (option?.maxReferences && image + video + audio > option.maxReferences) return false;
    if (option?.frameRole) return !video && !audio && (option.frameRole === "either" ? image <= 2 : image === (option.frameRole === "both" ? 2 : 1));
    if (Array.isArray(mode)) return (preparing || image + video + audio > 0 || option?.allowEmptyReferences === true) && Object.entries(counts).every(([type, count]) =>
      count <= Number(mode.find((item) => item.startsWith(`${type}Reference:`))?.split(":")[1] ?? 0)
    );
    if (mode === "text") return image + video + audio === 0;
    if (video || audio) return false;
    if (mode === "singleImage") return image === 1;
    if (mode === "startEndRequired") return image === 2;
    return ["endFrameOptional", "startFrameOptional"].includes(mode) && image >= 1 && image <= 2;
  });
}

function getRatios(choice: NodeMediaModel, mode: unknown, duration?: number, resolution?: string) {
  return getVideoModeRatios(choice, mode, duration, resolution, Object.values(mediaCounts.value).some(count => count > 0));
}

function getDurations(choice: NodeMediaModel) {
  return [...new Set((choice.durationResolutionMap ?? []).flatMap((item) => item.duration))].filter(duration => !data.value.retake || (duration >= 4 && duration <= 30)).sort((a, b) => a - b);
}

// 片段按 0.1 秒选取，每段独立四舍五入到整秒提交和报价：截取时拉伸到整秒，取回后再拉伸回选区时长拼接。
function requestDuration(length: number, choice = selectedModel.value) {
  const rounded = Math.round(length);
  const durations = choice ? getDurations(choice) : [];
  return durations.length ? durations.find(duration => duration === rounded) : rounded;
}
const maxClipLength = computed(() => Math.min(30, (selectedModel.value && getDurations(selectedModel.value).at(-1)) || 30));

function getResolutions(choice: NodeMediaModel, duration?: number) {
  // ACT: 当前视频分辨率使用 p 单位；出现其他单位时再统一换算。
  return [...new Set((choice.durationResolutionMap ?? []).filter((item) => item.duration.includes(duration!)).flatMap((item) => item.resolution))]
    .sort((left, right) => (Number.parseFloat(left) || Infinity) - (Number.parseFloat(right) || Infinity));
}

function selectRatio(ratios: string[], current: string) {
  if (ratios.includes(current)) return current;
  return ratios.includes("9:16") ? "9:16" : ratios[0] ?? "";
}

// 重拍片段要拼回原片，比例跟随原视频，取模型支持的最接近比例。
function sourceRatio(ratios: string[]) {
  if (!sourceAspect.value) return;
  const distance = (ratio: string) => {
    const [width, height] = ratio.split(":").map(Number);
    return Math.abs(Math.log(width! / height! / sourceAspect.value));
  };
  return ratios.filter(ratio => Number.isFinite(distance(ratio))).sort((left, right) => distance(left) - distance(right))[0];
}

// 空节点允许先选参考模式；提交仍使用 matchingModes 检查真实素材要求。
// ACT: 引用改变时只替换不适用的模式；普通媒体优先作为参考，避免自动变成首尾帧。
watch([selectedModel, selectableModes, () => data.value.mode], ([choice, matches]) => {
  if (!choice || matches.some((item) => JSON.stringify(item) === data.value.mode)) return;
  const frameOption = choice.videoModeOptions?.find(item => item.frameRole === "either");
  if (frameOption && ['"singleImage"', '"startFrameOptional"', '"startEndRequired"'].includes(data.value.mode)) {
    data.value.frameReferences ??= data.value.mode === '"startFrameOptional"' ? { first: null } : {};
    data.value.mode = JSON.stringify(frameOption.mode);
    return;
  }
  if (choice.videoModeOptions?.some(item => item.frameRole === "either" && JSON.stringify(item.mode) === data.value.mode)) return;
  const modes = choice.mode ?? [];
  const mode = matches.find(Array.isArray) ?? matches.find((item) => item === "singleImage")
    ?? matches.find((item) => item === "endFrameOptional") ?? matches[0]
    ?? modes.find((item) => JSON.stringify(item) === data.value.mode) ?? modes.find(Array.isArray) ?? modes[0];
  data.value.mode = mode === undefined ? "" : JSON.stringify(mode);
}, { flush: "sync" });
// ACT: 参数在节点内归一化，未选中、未挂载底部设置时也可由 Agent 直接生成。
watch([selectedModel, selectedMode, ratioOptions, () => data.value.duration, () => data.value.resolution, () => data.value.ratio, clipLength, sourceAspect], ([choice]) => {
  if (!choice) return;
  const durations = getDurations(choice);
  // 重拍的时长跟随当前片段，只用来筛选可选的分辨率和比例。
  if (data.value.retake) data.value.duration = requestDuration(clipLength.value, choice) ?? durations[0];
  else if (!durations.includes(data.value.duration!)) data.value.duration = durations[0];
  const resolutions = getResolutions(choice, data.value.duration);
  if (!resolutions.includes(data.value.resolution)) data.value.resolution = resolutions[0] ?? "";
  data.value.ratio = (data.value.retake && sourceRatio(ratioOptions.value)) || selectRatio(ratioOptions.value, data.value.ratio);
  if (choice.audio !== "optional") data.value.generateAudio = choice.audio === true;
}, { flush: "sync" });
const modelGroups = computed(() => groupNodeModels(models.value, selectedModel.value));
function getGenerationPrompt(prompt: string, references = refList.value) {
  const original = [
    prompt.trim(),
    ...references.flatMap((item, index) => (item.dataType === "STRING" && item.value?.trim() ? [`参考 ${index + 1}：\n${item.value.trim()}`] : [])),
  ]
    .filter(Boolean)
    .join("\n\n");
  return original && guideText.value ? original + "\n\n影视指导\n" + guideText.value : original;
}
const generationPrompt = computed(() => getGenerationPrompt(data.value.prompt));
// 报价和提交都按稳定 ID 解析提示词引用，顺序变化后仍对应同一份请求。
function resolvePrompt(section: Pick<RetakeClip, "prompt" | "promptModel">, clipLength?: number) {
  if (!section.promptModel.length) return section.prompt;
  let valid = true;
  // 重拍提交的是截取后的片段，时间标签改写为从 00:00 开始。
  const requestModel = clipLength === undefined ? section.promptModel : section.promptModel.map(line => line.map(tag =>
    isRetakeTime(tag) ? { type: "Write" as const, text: `00:00-${clipTime(clipLength)}` } : tag));
  const prompt = getPromptText(requestModel, referenceId => {
    const value = referenceMentions.value.find(reference => reference.id === referenceId)?.value;
    if (value === undefined) valid = false;
    return value ?? "";
  });
  return valid ? prompt : undefined;
}
const resolvedPrompt = computed(() => resolvePrompt(data.value));
const previewText = computed(() => {
  const prompts = data.value.retake ? retakeInputs.value.map(input => input?.prompt) : [resolvedPrompt.value === undefined ? undefined : getGenerationPrompt(resolvedPrompt.value)];
  const empty = "尚未填写主体提示词\n\n影视指导\n" + guideText.value;
  return prompts.map(prompt => prompt === undefined ? "请检查素材引用和片段时长" : prompt || empty).join("\n\n——\n\n") || empty;
});
const generationInput = computed(() => resolvedPrompt.value === undefined ? undefined : getGenerationInput(resolvedPrompt.value));
// 参考片段与生成结果都按四舍五入后的整秒计时，提示词的时间标签同样改写。
const retakeInputs = computed(() => trackClips.value.map((clip, index) => {
  const duration = requestDuration(clip.length);
  const prompt = duration === undefined ? undefined : resolvePrompt(promptSections.value[index]!, duration);
  return prompt === undefined ? undefined : getGenerationInput(prompt, duration);
}));
// 提交时原片换成拉伸到整秒的片段：报价按各段四舍五入后的时长计算参考视频，合计为各段之和。
const referenceDurations = ref(new Map<string, number>());
function setReferenceDuration(item: typeof refList.value[number], seconds?: number) {
  if (item.dataType !== "VIDEO" || !item.value) return;
  if (seconds) referenceDurations.value.set(item.value.url, seconds);
  else referenceDurations.value.delete(item.value.url);
}
watch(() => refList.value.flatMap(item => item.dataType === "VIDEO" && item.value ? [item.value.url] : []), paths => {
  for (const path of referenceDurations.value.keys()) if (!paths.includes(path)) referenceDurations.value.delete(path);
});
const priceInput = computed(() => {
  if (data.value.retake) return retakeInputs.value.length && retakeInputs.value.every(Boolean)
    ? retakeInputs.value.map(input => ({ ...input!, videoDurations: input!.videos?.map(() => input!.duration!) })) : undefined;
  const input = generationInput.value;
  if (input?.providerId !== "wxksai" || !input.videos?.length) return input;
  // 预览已经读取了本地视频元数据，估价不再另行读取或上传文件。
  return { ...input, videoDurations: input.videos.map(video => referenceDurations.value.get(video.path) ?? 0) };
});
const mediaQuote = useMediaPrice(ai, "video", () => priceInput.value, () => selectedModel.value?.supportsPrice === true);
const generationState = useNodeGeneration(outputs, () => generationController?.abort(), {
  ai, models, quote: mediaQuote,
  recover(results, tasks, signal) {
    tasks.forEach((task, index) => rememberXyqResults(results[index] ?? [], task));
    const clips = tasks.map(task => task.recoveryData as RetakeRecovery | undefined);
    // 旧版单段重拍任务没有恢复信息，沿用生成片段作为输出。
    return clips.every(clip => typeof clip?.source === "string") ? applyRetake(results, clips as RetakeRecovery[], signal) : Promise.resolve(results[0] ?? []);
  },
});
const { generating, costBlocked, pendingRecovery, cancelling } = generationState;
const generationCard = computed(() => generationState.generationCard("video", data.value.ratio, displayUrl.value ? videoAspect.value : undefined,
  data.value.retake && generating.value ? retakeStage.value || "正在重拍片段…" : undefined));
const currentXyqResult = computed(() => {
  const parsed = xyqDraftInfoSchema.safeParse(outputFile.value && data.value.xyqDrafts?.[outputFile.value.url]);
  return parsed.success ? parsed.data : undefined;
});
const draftFinalModel = computed(() => models.value.find(model => model.providerId === "xiaoyunque" && model.modelId === currentXyqResult.value?.modelId && model.videoDraft));
function rememberXyqResults(results: NodeMediaResult[], task?: NodeGenerationTask) {
  if (task?.providerId !== "xiaoyunque") return;
  const parsed = xyqDraftTaskSchema.safeParse(task.providerData);
  if (!parsed.success) return;
  const info = parsed.data;
  const records = { ...data.value.xyqDrafts };
  for (const output of info.draftOutputs) {
    const result = results[output.index];
    if (result?.mediaType !== "video") continue;
    records[result.path] = { stage: info.stage, sourceJobId: info.xyqJobId, modelId: task.modelId, threadId: info.threadId, runId: info.runId,
      ...(output.draftTaskId ? { draftTaskId: output.draftTaskId } : {}), ...(typeof output.draft === "boolean" ? { draft: output.draft } : {}) };
  }
  data.value.xyqDrafts = records;
}
function currentGenerationTask() {
  const tasks = (node.data as { mediaTask?: NodeGenerationTask | NodeGenerationTask[] }).mediaTask;
  return Array.isArray(tasks) ? tasks[0] : tasks;
}
async function startDraftFinal() {
  const source = currentXyqResult.value, choice = draftFinalModel.value;
  if (!source || source.stage !== "draft" || source.draft === false || !source.draftTaskId || !choice) throw new Error("当前样片缺少可核实的样片任务 ID 或原 Draft 模型不可用，未提交转成片");
  if (generating.value || pendingRecovery.value || cancelling.value || deleting.value || uploading.value || actions.value?.processing) throw new Error("节点仍有正在处理或未确认的任务，请先处理原任务");
  const controller = generationController = new AbortController();
  generation = generationState.run(async directory => {
    const results = await generationState.generate("video", { directory, ...getNodeModelIdentity(choice), outputDirectory: `assets/${id}`,
      prompt: "使用已保存样片生成成片，继承样片参数", other: { xyqDraftTaskId: source.draftTaskId!, xyqDraftSourceJobId: source.sourceJobId } }, controller.signal);
    controller.signal.throwIfAborted();
    const result = results[0];
    if (!result) throw new Error("供应商未返回成片");
    rememberXyqResults(results, currentGenerationTask());
    outputs.value.video = { dataType: "VIDEO", value: { url: result.path, mimeType: result.mimeType } };
  }).catch(error => showNodeError(error, "样片转成片失败")).finally(() => { generationController = undefined; });
}
const retakeStage = ref("");
watch(generating, value => { if (!value) retakeStage.value = ""; });
watch(generating, value => { if (!value && !disposed && !deleting.value && !models.value.length) void loadModels().catch(error => showNodeError(error, "模型读取失败")); });

function getGenerationInput(prompt: string, duration = data.value.duration): Omit<NodeVideoRequest, "directory"> | undefined {
  const choice = selectedModel.value;
  if (!choice) return;
  const references = refList.value;
  const images: NonNullable<NodeVideoRequest["images"]> = [];
  const videos: NonNullable<NodeVideoRequest["videos"]> = [];
  const audios: NonNullable<NodeVideoRequest["audios"]> = [];
  const referenceOrder: NonNullable<NodeVideoRequest["referenceOrder"]> = references.map(item => {
    if (item.dataType === "IMAGE" && item.value) {
      const index = images.push({ path: item.value.url, mimeType: item.value.mimeType }) - 1;
      return { type: "image", index };
    }
    if (item.dataType === "VIDEO" && item.value) {
      const index = videos.push({ path: item.value.url, mimeType: item.value.mimeType }) - 1;
      return { type: "video", index };
    }
    if (item.dataType === "AUDIO" && item.value) {
      const index = audios.push({ path: item.value.url, mimeType: item.value.mimeType }) - 1;
      return { type: "audio", index };
    }
    return { type: "text" };
  });
  const imageReferences = references.filter(item => item.dataType === "IMAGE");
  const frameIndex = (role: FrameRole) => imageReferences.findIndex(item => referenceId(item) === data.value.frameReferences?.[role]);
  const firstIndex = frameRole.value === "either" || optionalFirstFrame.value ? frameIndex("first") : 0;
  const lastIndex = frameRole.value === "either" ? frameIndex("last") : frameRole.value === "last" || selectedMode.value === "startFrameOptional" && images.length === 1 ? 0 : 1;
  const firstFrame = (optionalFirstFrame.value || frameMode.value && frameRole.value !== "last" && (frameRole.value === "either" || selectedMode.value !== "startFrameOptional" || images.length > 1)) ? images[firstIndex] : undefined;
  const lastFrame = frameMode.value && frameRole.value !== "first" ? images[lastIndex] : undefined;
  return {
    ...getNodeModelIdentity(choice),
    prompt: getGenerationPrompt(prompt, references),
    mode: selectedMode.value,
    duration,
    resolution: data.value.resolution || undefined,
    ratio: data.value.ratio || undefined,
    generateAudio: choice.audio === "optional" ? data.value.generateAudio : choice.audio,
    other: Object.keys(data.value.other).length ? { ...data.value.other } : undefined,
    outputDirectory: `assets/${id}`,
    images: frameMode.value ? undefined : optionalFirstFrame.value && firstFrame ? images.filter((_, index) => index !== firstIndex) : images,
    firstFrame,
    lastFrame,
    videos,
    audios,
    referenceOrder: referenceOrder.map(reference => {
      if (reference.type !== "image") return reference;
      if (frameMode.value) return { type: reference.index === firstIndex && firstFrame ? "firstFrame" : "lastFrame" };
      if (optionalFirstFrame.value && firstFrame) return reference.index === firstIndex ? { type: "firstFrame" }
        : { type: "image", index: reference.index - (reference.index > firstIndex ? 1 : 0) };
      return reference;
    }),
  };
}
const outputFile = computed(() => outputs.value.video?.dataType === "VIDEO" ? outputs.value.video.value : undefined);
const previewUrl = files.useFileUrl(
  outputFile,
  (error) => showNodeError(error, "视频读取失败")
);
type PreviewMode = "clip" | "full" | "result";
const previewMode = ref<PreviewMode>("result");
const clipPlaying = computed(() => previewMode.value === "clip" && !!player.value?.playing);
const displayUrl = computed(() => previewMode.value === "result" ? previewUrl.value || sourceUrl.value : sourceUrl.value);
const playRange = computed(() => previewMode.value === "clip" && clipReady.value ? { start: clipStart.value, end: clipEnd.value } : undefined);
let pendingPreview: { time: number; play: boolean } | undefined;
watch([sourceUrl, previewUrl], () => { pendingPreview = undefined; previewMode.value = previewUrl.value ? "result" : "full"; }, { immediate: true });
async function startPreview() {
  await nextTick();
  if (!pendingPreview || !player.value?.ready) return;
  const { time, play } = pendingPreview;
  pendingPreview = undefined;
  player.value.seek(time);
  if (play) await player.value.playVideo();
}
function inspectBoundary(time: number) {
  player.value?.pause();
  previewMode.value = "clip";
  pendingPreview = { time, play: false };
  void startPreview();
}
async function togglePreview(mode: PreviewMode) {
  if (mode === previewMode.value && player.value?.playing) {
    player.value.pause();
    return;
  }
  const resume = mode === previewMode.value && player.value?.ready;
  player.value?.pause();
  previewMode.value = mode;
  if (resume) await player.value?.playVideo();
  else {
    pendingPreview = { time: mode === "clip" ? clipStart.value : 0, play: true };
    await startPreview();
  }
}

onMounted(() => {
  window.addEventListener("myDream:plugin-installed", refreshProviderModels);
  window.addEventListener("myDream:provider-config-changed", refreshProviderModels);
  void loadModels().catch(error => { if (!disposed) showNodeError(error, "模型读取失败"); });
});
onScopeDispose(() => {
  disposed = true;
  window.removeEventListener("myDream:plugin-installed", refreshProviderModels);
  window.removeEventListener("myDream:provider-config-changed", refreshProviderModels);
  generationController?.abort();
});

async function refreshProviderModels(event?: Event) {
  if (event?.type === "myDream:plugin-installed" && (event as CustomEvent<{ type?: string }>).detail?.type !== "provider") return;
  try {
    await generation;
    if (!disposed && !deleting.value) await loadModels();
  } catch (error) {
    if (!disposed) showNodeError(error, "模型读取失败");
  }
}

async function setVideoFile(file: File, canCommit?: () => boolean): Promise<string | void> {
  if (canCommit && !canCommit()) return;
  if (actions.value?.processing || generating.value || deleting.value || uploading.value || disposed) return;
  const mimeType = getMediaMimeType(file);
  if (!mimeType.startsWith("video/")) return void showNodeError("请选择视频文件", "视频替换失败");
  if (!file.size || file.size > 100 * 1024 * 1024) return void showNodeError("视频不能为空且不能超过 100 MB", "视频替换失败");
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
    outputs.value.video = { dataType: "VIDEO", value: { url, mimeType } };
    return url;
  } catch (error) {
    showNodeError(error, "视频替换失败");
  } finally {
    uploading.value = false;
  }
}

function loadModels() {
  if (modelsRequest) return modelsRequest;
  modelsLoading.value = true;
  modelsRequest = ai.getMediaModels().then((items) => {
    if (disposed || deleting.value || generating.value && models.value.length) return;
    models.value = items.filter(item => item.type === "video" && (!data.value.retake || (item.providerId.toLowerCase() === "mydream" && item.modelId === "Seedance 2.5")));
    // ACT: 只给空配置选默认模型（优先上次手动选择的），保留暂时不可用的旧选择及其参数。
    if (!data.value.model || (data.value.retake && !findNodeModel(models.value, data.value.model))) {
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

async function startGeneration() {
  if (actions.value?.processing) throw new Error("视频处理中，请稍后重试");
  if (cancelling.value) throw new Error("任务正在取消，请稍后重试");
  if (generating.value) throw new Error("视频正在生成，请等待完成");
  if (uploading.value) throw new Error("视频正在替换，请等待完成");
  if (uploadingReference.value) throw new Error("参考素材正在上传，请等待完成");
  if (deleting.value) throw new Error("节点正在删除");
  if (pendingRecovery.value) {
    generation = generationState.resume().catch(error => showNodeError(error, "视频任务复查失败"));
    return { status: "generating" };
  }
  const choice = selectedModel.value;
  if (!choice) throw new Error("请先选择视频模型");
  if (Array.isArray(selectedMode.value) && !Object.values(mediaCounts.value).some(Boolean)
    && !choice.videoModeOptions?.find(option => JSON.stringify(option.mode) === data.value.mode)?.allowEmptyReferences) {
    throw new Error("参考模式尚未添加素材，请先连接图片、视频或音频，也可粘贴带 @素材完整名称 的提示词自动引用");
  }
  if (frameRole.value === "either") {
    const { first, last } = data.value.frameReferences ?? {};
    const images = refList.value.filter(item => item.dataType === "IMAGE");
    if (!first && !last) throw new Error("请在首帧或尾帧槽位中至少选择一张图片");
    if (images.length > 2 || images.some(item => ![first, last].includes(referenceId(item))) || mediaCounts.value.video || mediaCounts.value.audio) throw new Error("首尾帧模式仅使用两个槽位中的图片；请移除多余图片、视频和音频引用，或切换全能参考");
  }
  if (optionalFirstFrame.value && data.value.frameReferences?.first
    && !refList.value.some(item => item.dataType === "IMAGE" && referenceId(item) === data.value.frameReferences?.first)) throw new Error("首帧锁定图片已失效，请重新选择");
  if (data.value.retake && !retakeReady.value) throw new Error("请连接一个原视频，选择不超出原片的 4–30 秒片段，并为每个片段填写提示词");
  const unsupported = data.value.retake ? trackClips.value.find(clip => requestDuration(clip.length, choice) === undefined) : undefined;
  if (unsupported) throw new Error(`当前模型不支持 ${unsupported.length} 秒片段四舍五入后的 ${Math.round(unsupported.length)} 秒，请调整片段时长`);
  const inputs = data.value.retake ? retakeInputs.value : [generationInput.value];
  if (!inputs.every(Boolean)) throw new Error("提示词引用的素材已失效，请重新选择引用");
  if (inputs.some(input => /@(?:首帧|时长)\s*\(/.test(input!.prompt))) throw new Error("首帧或时长语法尚未解析，请检查素材、模型和时长档位，再重新粘贴");
  if (inputs.some(input => !input!.prompt)) throw new Error("请输入生成提示词");
  if (refList.value.some(item => item.value === undefined)) throw new Error("引用节点暂无内容，请先补充引用内容");
  for (const match of inputs.flatMap(input => [...input!.prompt.matchAll(/\{\{ref (\d+)\}\}/g)])) {
    const reference = refList.value[Number(match[1]) - 1];
    if (reference?.dataType === "STRING" && !reference.value?.trim()) throw new Error(`参考 ${match[1]} 的文本为空，请补充内容或移除提示词中的引用`);
  }
  if (choice.mode?.length && !matchingModes.value.some(mode => JSON.stringify(mode) === data.value.mode)) throw new Error("当前生成模式不适合这些参考素材，请更换模式或调整引用");
  const controller = new AbortController();
  const retake = data.value.retake ? { source: sourceFile.value!.url, clips: trackClips.value.map(clip => ({ start: clip.start, end: clip.start + clip.length })) } : undefined;
  generationController = controller;
  // ACT: 工具立即返回；任务身份先保存，卸载只停止等待，重新打开后复查。
  generation = generationState.run(async directory => {
    if (!retake) {
      const results = await generationState.generate("video", { ...inputs[0]!, directory }, controller.signal);
      const [result] = results;
      controller.signal.throwIfAborted();
      if (!result) throw new Error("供应商未返回视频");
      rememberXyqResults(results, currentGenerationTask());
      outputs.value.video = { dataType: "VIDEO", value: { url: result.path, mimeType: result.mimeType } };
      return;
    }
    // 每个片段截取后单独提交；全部完成后再替换回原片对应区间。
    retakeStage.value = `正在截取 ${retake.clips.length} 个片段…`;
    const workspace = files.getWorkspaceFiles();
    const engine = await ffmpeg(controller.signal);
    for (const path of ["assets", `assets/${id}`]) {
      await workspace.mkdir(path).catch(error => { if (error?.response?.data?.data?.code !== "EEXIST") throw error; });
    }
    const items: { input: NodeVideoRequest; recoveryData: RetakeRecovery }[] = [];
    for (const [index, clip] of retake.clips.entries()) {
      const videoPath = `assets/${id}/retake${crypto.randomUUID()}.mp4`;
      const duration = inputs[index]!.duration!;
      await processVideo(engine, retake.source, { action: "trim", videoPath, ...clip, stretchTo: duration }, controller.signal);
      items.push({ input: { ...inputs[index]!, videos: [{ path: videoPath, mimeType: "video/mp4" }], directory }, recoveryData: { source: retake.source, ...clip, duration } });
    }
    retakeStage.value = `正在生成 ${items.length} 个片段…`;
    const results = await generationState.generateBatch("video", items, controller.signal);
    const [result] = await applyRetake(results, items.map(item => item.recoveryData), controller.signal);
    controller.signal.throwIfAborted();
    outputs.value.video = { dataType: "VIDEO", value: { url: result!.path, mimeType: result!.mimeType } };
  })
    .catch((error) => showNodeError(error, "视频生成失败"))
    .finally(() => {
      generationController = undefined;
    });
  return { status: "generating" };
}

/** 各片段任务结果按原选区拼回原视频；生成恢复时也走这里。 */
async function applyRetake(results: NodeMediaResult[][], clips: RetakeRecovery[], signal: AbortSignal): Promise<NodeMediaResult[]> {
  const replacements = results.map(([result], index) => {
    if (result?.mediaType !== "video") throw new Error("供应商未返回视频");
    return { ...clips[index]!, path: result.path };
  });
  const videoPath = `assets/${id}/retake${crypto.randomUUID()}.mp4`;
  retakeStage.value = "正在拼接视频…";
  await spliceVideo(await ffmpeg(signal), clips[0]!.source, replacements, videoPath, signal);
  return [{ mediaType: "video", path: videoPath, mimeType: "video/mp4" }];
}

nodeEvent.on("save", (reason) => {
  if (reason === "reload" && (generating.value || uploading.value || deleting.value)) throw new Error("视频处理中，请完成后再刷新节点");
});
nodeEvent.on("delete", async () => {
  if (uploading.value) throw new Error("视频正在替换，请稍后删除节点");
  deleting.value = true;
  try {
    await generationState.cancel(false);
    await generation;
    await files.removeNodeFiles();
  } finally {
    deleting.value = false;
  }
});

async function resizeVideo(event: Event) {
  const video = event.currentTarget as HTMLVideoElement;
  if (sourceUrl.value && displayUrl.value === sourceUrl.value && Number.isFinite(video.duration)) sourceDuration.value = video.duration;
  if (!video.videoWidth || !video.videoHeight) return;
  videoAspect.value = video.videoWidth / video.videoHeight;
  await nextTick();
  updateNodeInternals();
}

function getConfig() {
  return {
    promptRules: selectedModel.value?.associationSkills && selectedModel.value.promptProfile
      ? { skill: selectedModel.value.associationSkills, path: selectedModel.value.promptProfile } : null,
    config: {
      providerId: selectedModel.value?.providerId ?? "",
      modelId: selectedModel.value?.modelId ?? "",
      duration: data.value.duration,
      resolution: data.value.resolution,
      ratio: data.value.ratio,
      mode: selectedMode.value,
      ...(frameRole.value === "either" || optionalFirstFrame.value ? { frameReferences: { first: data.value.frameReferences?.first ?? null, last: optionalFirstFrame.value ? null : data.value.frameReferences?.last ?? null } } : {}),
      generateAudio: data.value.generateAudio,
      other: data.value.other,
    },
    models: models.value,
    ratios: ratioOptions.value,
    matchingModes: matchingModes.value,
    selectableModes: selectableModes.value,
    references: referenceMentions.value.map(item => ({ id: item.id, label: item.label, dataType: item.dataType })),
  };
}

nodeTools.register({
  name: "getConfig",
  description: "读取此视频生成节点的当前配置、自定义配置 other、可选视频模型能力及适合当前引用的模式；promptRules 给出当前型号的提示词技能名与技能内相对 path，写提示词前查找并读取对应技能及规则，null 表示未声明；models 中的 rules 声明自定义字段，不含密钥；videoModeOptions 的 label、frameRole、maxReferences 说明模式名称、首尾帧用途及素材总量限制；ratios 为当前模式、时长与分辨率的可选比例，其他组合见 durationResolutionMap",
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
  description: "修改此视频生成节点的模型、时长、分辨率、比例、模式、声音或自定义配置 other；先用 getConfig 查询能力，providerId 与 modelId 必须同时提供；frameReferences 用 references 中图片的稳定 id 指定 first/last，null 表示空槽：frameRole=either 须覆盖全部图片且不重复；optionalFirstFrame=true 的全能参考可仅指定 first，last 须为 null，其他图片及音频仍作普通参考；other 按目标模型 rules 填写；不修改提示词、不启动生成",
  parameters: z.strictObject({
    providerId: z.string().min(1).optional(),
    modelId: z.string().min(1).optional(),
    duration: z.number().positive().optional(),
    resolution: z.string().min(1).optional(),
    ratio: z.string().min(1).optional(),
    mode: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]).optional(),
    frameReferences: z.strictObject({ first: z.string().min(1).nullable(), last: z.string().min(1).nullable() }).optional(),
    generateAudio: z.boolean().optional(),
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
    if (!choice) throw new Error("请选择 getConfig 返回的有效视频模型");
    const durations = getDurations(choice);
    if (args.duration !== undefined && !durations.includes(args.duration)) throw new Error(`当前模型不支持时长 ${args.duration}，可选：${durations.join("、")}`);
    const duration = args.duration ?? (durations.includes(data.value.duration!) ? data.value.duration : durations[0]);
    const resolutions = getResolutions(choice, duration);
    if (args.resolution !== undefined && !resolutions.includes(args.resolution)) throw new Error(`当前时长不支持分辨率 ${args.resolution}，可选：${resolutions.join("、")}`);
    const resolution = args.resolution ?? (resolutions.includes(data.value.resolution) ? data.value.resolution : resolutions[0] ?? "");
    const targetMode = args.mode ?? choice.mode?.find(item => JSON.stringify(item) === data.value.mode)
      ?? getMatchingModes(choice)[0];
    const ratios = getRatios(choice, targetMode, duration, resolution);
    if (args.ratio !== undefined && !ratios.includes(args.ratio)) throw new Error(`当前模型不支持比例 ${args.ratio}，可选：${ratios.join("、")}`);
    const ratio = args.ratio ?? selectRatio(ratios, data.value.ratio);
    if (args.mode !== undefined && !getMatchingModes(choice, true).some((item) => JSON.stringify(item) === JSON.stringify(args.mode))) throw new Error("所选模式不受当前模型支持或不适用于当前引用，请根据模型能力及已连接素材选择");
    if (args.frameReferences) {
      const option = choice.videoModeOptions?.find(item => JSON.stringify(item.mode) === JSON.stringify(targetMode));
      if (option?.frameRole !== "either" && !option?.optionalFirstFrame) throw new Error("当前模式不支持指定首尾帧槽位");
      const images = refList.value.filter(item => item.dataType === "IMAGE").map(referenceId);
      const assigned = Object.values(args.frameReferences).filter((key): key is string => key !== null);
      if (option.optionalFirstFrame && args.frameReferences.last !== null) throw new Error("全能参考仅支持可选首帧锁定，尾帧槽须为空");
      if (new Set(assigned).size !== assigned.length || !option.optionalFirstFrame && assigned.length !== images.length || assigned.some(key => !images.includes(key))) throw new Error("首尾帧槽位须使用已连接的图片引用 ID；首尾帧模式的每张图片须分配一次");
    }
    if (args.generateAudio !== undefined && choice.audio !== "optional" && args.generateAudio !== (choice.audio === true)) throw new Error("当前模型不支持切换声音，请查看 getConfig 返回的 audio 能力");
    const other = getModelFormValues(choice, choice === selectedModel.value ? data.value.other : {}, args.other);
    data.value.model = getNodeModelKey(choice);
    data.value.duration = duration;
    data.value.resolution = resolution;
    data.value.ratio = ratio;
    if (args.mode !== undefined) data.value.mode = JSON.stringify(args.mode);
    if (args.frameReferences) data.value.frameReferences = { ...args.frameReferences };
    if (args.generateAudio !== undefined) data.value.generateAudio = args.generateAudio;
    data.value.other = other;
    return getConfig();
  },
});

nodeTools.register({
  name: "setPrompt",
  description: "修改此节点的视频生成提示词，仅接收 prompt，支持 {{ref 1}} 等参考标记；时长 duration、分辨率等配置须先用 node:getConfig 查询能力，再单独调用 node:setConfig；不启动生成",
  parameters: z.strictObject({ prompt: z.string() }),
  execute({ prompt: value }) {
    if (deleting.value) throw new Error("节点正在删除，请稍后修改");
    data.value.prompt = value;
    data.value.promptModel = value.split("\n").map((text) => [{ type: "Write", text }]);
    return { prompt: value };
  },
});

async function prepareVideo(signal?: AbortSignal, requireDriver = false) {
  signal?.throwIfAborted();
  if (generating.value || deleting.value) throw new Error("节点正在生成或删除，暂不能准备工作流");
  await loadModels();
  signal?.throwIfAborted();
  if (generating.value || deleting.value) throw new Error("节点正在生成或删除，暂不能准备工作流");
  const context = nodePersistence?.();
  if (!context) throw new Error("当前节点没有工作区上下文");
  const request = getGenerationInput(data.value.prompt);
  if (!request || request.providerId !== "localEngines" || request.modelId !== "h3Full1130") throw new Error("仅支持本地 H3 工作流准备");
  if (requireDriver && request.other?.audioDriver !== true) throw new Error("请先为本地 H3 开启音频驱动");
  if (/@(?:首帧|时长)\s*\(/.test(request.prompt)) throw new Error("首帧或时长语法尚未解析，请检查素材、模型和时长档位，再重新粘贴");
  await context.save(signal);
  const response = await fetch("/api/localEngines/prepareVideo", {
    method: "POST", headers: { "Content-Type": "application/json", "x-mydream-workspace": "1" },
    body: JSON.stringify({ directory: context.directory, request }), signal,
  });
  const result = await response.json();
  if (!response.ok || result.code !== 200) throw new Error(result.message || "H3 工作流准备失败");
  return result.data;
}

nodeTools.register({
  name: "prepareAudioDriver",
  description: "为当前本地 H3 节点准备真实音频驱动：读取已连接正式配音，尾部补静音，写入原生驱动档案并检查工作流；不提交视频生成、不替换已有视频。须先用 setConfig 在 other 中开启 audioDriver。返回配音、静音尾段和驱动时长。",
  parameters: z.strictObject({}),
  execute: (_args, { signal }) => prepareVideo(signal, true),
});

nodeTools.register({
  name: "prepareVideo",
  description: "准备并核对本地 H3 的首帧锁定或音频驱动工作流：上传当前引用，组装实际生成用的工作流并检查本地节点与模型；返回首帧第 0 帧锚及音色参考数量。不提交采样任务、不生成视频、不替换已有结果。须先设置首帧或开启音频驱动。",
  parameters: z.strictObject({}),
  execute: (_args, { signal }) => prepareVideo(signal),
});

nodeTools.register({
  name: "generateVideo",
  description: "启动此节点的后台视频生成，使用当前提示词、模型、模式、时长、分辨率、比例和参考素材；立即返回已开始，用 getGenerationStatus 查询完成结果，cancelGeneration 停止生成",
  parameters: z.strictObject({}),
  execute(_args, { signal }) {
    signal?.throwIfAborted();
    return startGeneration();
  },
});
</script>

<style scoped lang="scss">
:global(.guidanceHeader) { display: none; }
:global(.el-dialog.videoPromptDialog) {
  padding: 0;
  border-radius: 24px;
  background: transparent;
  box-shadow: 0 16px 52px #0003;
}
.videoPromptStage {
  height: min(600px, calc(100dvh - 48px));
  .creationPanel {
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    height: 100%;
    margin: 0;
    padding: 8px;
    border-radius: 24px;
    background-color: var(--el-bg-color-overlay);
    .creationStrip { flex: none; }
    .promptCard {
      flex: 1;
      min-height: 0;
      :deep(.el-card__body) {
        box-sizing: border-box;
        height: 100%;
        display: flex;
        flex-direction: column;
        overflow-y: auto;
        scrollbar-width: thin;
        > * { flex-shrink: 0; }
      }
      .promptSources { flex-wrap: wrap; margin-bottom: 0; }
      :deep(.referenceList) { flex: none; margin-top: 8px; }
      :deep(.promptInputWrap) { flex: 1 0 100px; min-height: 0; }
      &:has([contenteditable]:focus) { border-color: var(--el-border-color-darker); }
      :deep(.chat-rich-text > [contenteditable]) {
        outline: none;
        > .chat-grid-wrap { margin: 0; }
      }
      .promptFooter { margin-top: 6px; }
    }
    @media (max-width: 540px) {
      .creationStrip .option button:not(.clear) {
        padding: 0 4px;
        justify-content: center;
        .guideArtwork { display: none; }
      }
    }
  }
}
.guidePanel {
  height: min(720px, 90vh); display:flex; color:#eee; font-size:14px; line-height:1.5; text-align:left;
  &.camera { height:min(660px,90vh); }
  .review { flex:1; min-width:0; padding:24px; display:flex; flex-direction:column;
    header, footer { display:flex; align-items:center; justify-content:space-between; font-size:16px; }
    pre { flex:1; overflow:auto; padding:20px; background:#202020; border-radius:16px; font-family:inherit; font-size:14px; line-height:1.9; white-space:pre-wrap; overflow-wrap:anywhere; }
    button { border:0; background:#343434; color:#eee; border-radius:8px; padding:8px 14px; cursor:pointer; font-size:13px; }
  }
}
.videoStudio {
  :deep(.titleBar) { padding: 0 3px 6px; gap: 5px; font-size: 12px; color: var(--el-text-color-secondary); }
  :deep(.contentCard) { border-radius: 10px; background: var(--el-fill-color-light); }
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

.creationPanel {
  --guidanceMotion: 240ms cubic-bezier(.22, .75, .3, 1);
  @media (prefers-reduced-motion: reduce) {
    --guidanceMotion: 0s;
  }
  margin-inline: -7px;
  padding-inline: 7px;
  border-radius: 22px;
  transition: padding-block var(--guidanceMotion), background-color var(--guidanceMotion), box-shadow var(--guidanceMotion);
  &.guidanceExpanded {
    padding-block: 7px;
    background-color: var(--el-bg-color-overlay);
    box-shadow: inset 0 0 0 1px var(--el-border-color-lighter), 0 8px 28px #0002;
    .creationStrip {
      height: 48px;
      margin-bottom: 7px;
      opacity: 1;
      transform: translateY(0);
      pointer-events: auto;
    }
  }
  .creationStrip {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 6px;
    height: 0;
    overflow: hidden;
    opacity: 0;
    transform: translateY(-6px);
    pointer-events: none;
    transition: height var(--guidanceMotion), margin-bottom var(--guidanceMotion), opacity var(--guidanceMotion), transform var(--guidanceMotion);
    .option {
      min-width:0; position:relative;
      button { display:flex; align-items:center; gap:9px; width:100%; height:48px; padding:0 10px; border:0; border-radius:15px; background:var(--el-fill-color); color:var(--el-text-color-regular); font:inherit; font-size:12px; cursor:pointer;
        &:hover:enabled { background:var(--el-fill-color-dark); color:var(--el-text-color-primary); }
        &:disabled { cursor:default; }
        span { min-width:0; text-align:left; }
        b { display:block; font-size:12px; color:var(--el-text-color-primary); text-overflow:ellipsis; overflow:hidden; white-space:nowrap; }
      }
      &.applied button:first-child { gap:5px; padding:0 19px 0 6px; font-size:10px; .guideArtwork { width:26px; margin:0; } }
      .clear { position:absolute; right:3px; top:5px; width:17px; height:17px; padding:0; justify-content:center; background:transparent; font-size:15px; }
    }
  }
}

.videoContent {
  .previewCorner { position: absolute; top: 6px; right: 6px; z-index: 2; display: flex; gap: 3px;
    :deep(.el-button) { margin: 0; min-width: 25px; width: 25px; height: 25px; padding: 4px; border-radius: 7px; background: #0007; color: #eee; font-size: 0; }
    :deep(.el-button > span:not(.el-icon)) { display: none; }
    :deep(.el-button .el-icon) { margin: 0; font-size: 14px; }
  }
  .nodeSkeleton.resized & {
    height: 100%;
    min-height: 0;
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
    --nodeMediaHeight: 100%;

    .videoEmpty { height: 100%; }
  }

  position: relative;
  display: grid;
  place-items: center;
  min-height: 230px;
  overflow: hidden;
  border-radius: 9px;

  .videoEmpty { height: 230px; }

}

.promptCard {
  border-radius: 17px;
  background: var(--el-bg-color);
  .promptSources { display: flex; align-items: center; gap: 4px; margin-bottom: 8px;
    :deep(.el-button) { margin: 0; height: 24px; padding: 0 6px; border-radius: 6px; background: var(--el-fill-color); font-size: 11px; color: var(--el-text-color-secondary); }
    :deep(.el-button.is-disabled) { color: var(--el-text-color-placeholder); }
    :deep(.el-button .el-icon) { font-size: 13px; }
    .guidanceToggle {
      display: grid;
      place-items: center;
      flex: none;
      width: 24px;
      height: 24px;
      margin-left: auto;
      padding: 0;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: var(--el-text-color-regular);
      cursor: pointer;
      transition: background-color var(--guidanceMotion), color var(--guidanceMotion);
      &:hover, &[aria-expanded="true"] {
        background: var(--el-fill-color-dark);
        color: var(--el-text-color-primary);
      }
      &:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 1px; }
    }
    .expandPrompt { background: transparent; padding: 0 4px; }
  }
  :deep(.promptInputWrap) { margin: 10px 2px 0; }
  .promptMeta { margin: 3px 0 6px; text-align: right; color: var(--el-text-color-placeholder); font-size: 11px; font-variant-numeric: tabular-nums;
    button { float:left; background:none; border:0; color:var(--el-text-color-regular); font-size:11px; cursor:pointer; &:hover { text-decoration:underline; } }
  }
  :deep(.retakeTime) {
    padding: 2px 6px;
    border-radius: 4px;
    background: var(--el-fill-color-dark);
    font-variant-numeric: tabular-nums;
  }
  .retakeEditor {
    margin-bottom: 12px;
    color: var(--el-text-color-regular);
    font-size: 13px;
    .retakeTrack {
      position: relative;
      height: 54px;
      overflow: hidden;
      border-radius: 5px;
      touch-action: none;
      user-select: none;
      cursor: crosshair;
      --rangeAccent: var(--el-color-primary);
      .trackFrames, .draftClip { pointer-events: none; }
      .trackClip, .draftClip {
        position: absolute;
        inset-block: 0;
        display: grid;
        place-items: center;
        box-sizing: border-box;
        container-type: inline-size;
        border: 2px solid var(--rangeAccent);
        border-radius: 5px;
        background: color-mix(in srgb, var(--rangeAccent) 12%, transparent);
        cursor: grab;
      }
      .savedClip, .draftClip { border-style: dashed; }
      // 时长固定在左上角始终显示；播放、删除放在下方两角避开时长，悬停或聚焦片段时才出现。
      .trackClip > .rangeDuration {
        position: absolute;
        top: 2px;
        left: 6px;
        pointer-events: none;
        background: transparent;
        color: var(--el-color-white);
        text-shadow: 0 1px 3px #000, 0 0 4px #000;
        font: 600 11px/14px var(--el-font-family, sans-serif);
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      .clipPlayback, .clipRemove { position: absolute; bottom: 4px; visibility: hidden; }
      .trackClip:hover, .trackClip:focus-within {
        > .clipPlayback, > .clipRemove { visibility: visible; }
      }
      .clipPlayback { left: 7px; }
      .clipRemove { right: 7px; }
      .clipPlayback, .clipRemove {
        display: grid;
        place-items: center;
        width: 22px;
        height: 22px;
        padding: 0;
        border: 0;
        border-radius: 50%;
        // 按钮叠在视频缩略图上，深浅主题都用半透明黑底白图标。
        color: white;
        background: rgb(0 0 0 / 60%);
        pointer-events: auto;
        cursor: pointer;
        &:enabled:hover { background: color-mix(in srgb, var(--rangeAccent) 55%, #101820); }
        &:focus-visible { outline: 2px solid white; outline-offset: 1px; }
        &:disabled { opacity: .55; cursor: default; }
        &.clipRemove:enabled:hover { background: color-mix(in srgb, var(--el-color-danger) 55%, #101820); }
      }
      // 片段较窄时缩小按钮，播放和删除仍直接可点。
      @container (max-width: 64px) {
        .clipPlayback, .clipRemove { width: 18px; height: 18px; }
        .clipPlayback { left: 4px; }
        .clipRemove { right: 4px; }
      }

      .rangeHandle {
        position: absolute;
        top: 0;
        height: 100%;
        width: 10px;
        padding: 0;
        border: none;
        border-radius: 3px;
        background: var(--rangeAccent);
        cursor: ew-resize;
        touch-action: none;
        transform: translateX(-50%);
        &::after { content: ""; display: inline-block; width: 2px; height: 14px; background: var(--el-color-white); }
      }

    }
  }
  .referenceHint {
    margin: 8px 0;
    color: var(--el-text-color-secondary);
    font-size: 12px;
  }
  .xyqDraftStatus { display: flex; flex-direction: column; gap: 5px; margin: 8px 0; padding: 9px 11px; border: 1px solid var(--el-border-color); border-radius: 8px; font-size: 12px; color: var(--el-text-color-regular); code { user-select: text; overflow-wrap: anywhere; } }
  .xyqDraftNotice { margin: 8px 0; color: var(--el-text-color-secondary); font-size: 12px; line-height: 1.5; }

  .promptFooter {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 2px;
    flex-wrap: wrap;

    .modelSelect { width: 184px; min-width: 0; }

    .generationActions {
      display: flex;
      align-items: center;
      gap: 5px;
      margin-left: auto;
    }
  }
}
</style>

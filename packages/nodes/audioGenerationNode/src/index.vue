<template>
  <nodeSkeleton
    v-bind="nodeProps"
    flushMedia
    class="audioStudio mediaStudio"
    :titleDetail="player?.duration ? `${Math.floor(player.duration / 60)}:${String(Math.floor(player.duration % 60)).padStart(2, '0')}` : undefined"
    :processing="uploading || uploadingReference"
    :progressSize="generationCard?.size"
    :topVisible="node.selected"
    :bottomVisible="node.selected"
    :bottomWidth="760"
    topWidth="max-content"
    :downloadUrl="previewUrl"
    :downloadName="outputFile?.url.split(/[\\/]/).at(-1)"
    :fullscreenVisible="false">
    <template #progress="{ readOnly }">
      <mediaGenerationCard v-if="generationCard" :state="generationCard" :selected="node.selected" :readOnly="readOnly" />
    </template>
    <template #topActions>
      <el-button :icon="IconTextRecognition" :loading="transcribing" :disabled="busy || !outputFile" text title="语音转文字" aria-label="语音转文字" @click.stop="transcribe">语音转文字</el-button>
      <el-button v-if="transcribing" :icon="IconPlayerStop" text title="取消转文字" aria-label="取消转文字" @click.stop="cancelTranscription">取消</el-button>
      <el-button :icon="IconScissors" :disabled="busy || !previewUrl" text title="剪辑音频" aria-label="剪辑音频" @click.stop="actions?.open('audioClip', $event)">剪辑音频</el-button>
      <el-button :icon="IconGauge" :disabled="busy || !previewUrl" text title="调整播放速度" aria-label="调整播放速度" @click.stop="actions?.open('audioSpeed', $event)">调整播放速度</el-button>
      <mediaToolMenu ref="toolMenu" :tools="actions?.audioSourceTools ?? []" :source="outputFile" sourceKind="audio" :importSource="setAudioFile" :disabled="busy" @select="actions?.openTool($event)"><template #beforeTools="{ close }"><audioPaddingSettings :disabled="busy" :hasAudio="!!outputFile" :processing="uploading" @apply="padCurrentAudio().finally(close)" /></template></mediaToolMenu>
    </template>
    <div class="audioContent nopan">
      <div v-if="node.selected" class="previewCorner nodrag" @pointerdown.stop @mousedown.stop @dblclick.stop><el-button :icon="IconTransfer" :loading="uploading" :disabled="busy" text circle title="替换当前音频" aria-label="替换当前音频" @click.stop="toolMenu?.replaceSource('替换当前音频')" /><mediaHistory compact mediaType="audio" :current="outputFile" :disabled="busy" @open="player?.pause()" @select="selectHistoryAudio" /></div>
      <audioPlayer v-if="previewUrl" ref="player" v-model:pcmOptions="pcmOptions" class="audioPreview" compact seekOnWaveform :src="previewUrl" :mimeType="outputFile?.mimeType" @loadedmetadata="updateNodeInternals">
        <template #time="{ current, total }">
          <span class="currentTime">{{ current.padStart(5, '0') }}</span>
          <span class="totalTime">{{ total.padStart(5, '0') }}</span>
        </template>
      </audioPlayer>
      <mediaEmpty v-else class="audioEmpty" label="暂无生成音频">
        <template #symbol>
          <svg width="36" height="36" viewBox="0 0 36 36" stroke="currentColor" stroke-linecap="round" stroke-width="3">
            <path d="M6 15v6m6-13v20m6-24v28m6-21v14m6-10v6" />
          </svg>
        </template>
        <template v-if="node.selected" #default>
          <button type="button" :disabled="busy" @click="toolMenu?.replaceSource('导入当前音频')">
            <icon-upload :size="13" />导入当前音频
          </button>
          <button v-if="!libtv && purpose !== 'design' && !mediaReferenceCount && !data.voice" type="button" :disabled="busy" @click="referenceFileInput?.click()">
            <icon-microphone :size="13" />上传参考音频
          </button>
        </template>
      </mediaEmpty>
    </div>
    <template #bottom>
      <div class="audioCreation">
      <nav class="purposeTabs" aria-label="音频创作用途"><button type="button" :class="{ selected: purpose === 'speech' }" :aria-pressed="purpose === 'speech'" :disabled="busy || pendingRecovery" @click="switchPurpose('speech')"><icon-microphone :size="16" />配音旁白</button><span :title="musicAvailable ? '文字生成配乐' : '请在媒体模型中启用配乐模型'"><button type="button" :class="{ selected: purpose === 'music' }" :aria-pressed="purpose === 'music'" :disabled="busy || pendingRecovery || !musicAvailable" @click="switchPurpose('music')"><icon-music :size="16" />音乐配乐</button></span><span title="音效：尚未接入对应模型"><button type="button" disabled><icon-wave-sine :size="16" />音效</button></span><span :title="designAvailable ? '音色设计与试音台词' : '尚未启用音色设计模型'"><button type="button" :class="{ selected: purpose === 'design' }" :aria-pressed="purpose === 'design'" :disabled="busy || pendingRecovery || !designAvailable" @click="switchPurpose('design')"><icon-wave-square :size="16" />音色生成</button></span></nav>
      <div class="creationPanel">
      <div v-if="purpose !== 'music' && !mcpDesign" class="voiceCards">
        <button v-if="purpose === 'design'" type="button" :disabled="busy" @click="voiceDescriptionInput?.focus()"><icon-microphone :size="22" /><span><small>音色设定</small><strong>自定义声音</strong></span></button>
        <button v-else type="button" :disabled="busy || (libtv && !requiresVoice)" @click="openVoicePicker"><icon-microphone :size="22" /><span><small>音色</small><strong>{{ voiceLabel }}</strong></span></button>
        <span :title="dramaMode ? '编辑本次演绎要求' : '当前模型未提供独立演绎设置'"><button type="button" :disabled="busy || !dramaMode" @click="performanceInput?.focus()"><icon-sparkles :size="22" /><span><small>表现力</small><strong>{{ performanceDirection ? '已设置' : '自然' }}</strong></span></button></span>
        <el-popover v-if="!requiresVoice" trigger="click" placement="top" :width="240" :disabled="busy"><template #reference><button type="button" :disabled="busy" aria-label="选择音频语言"><icon-world :size="22" /><span><small>语言</small><strong>{{ languageLabel }}</strong></span></button></template><el-select v-model="data.language" :disabled="busy" aria-label="音频语言"><el-option v-for="item in languageOptions" :key="item.value" :value="item.value" :label="item.label" /></el-select></el-popover>
      </div>
      <el-card class="promptCard" shadow="never" :bodyStyle="{ padding: '0 8px' }">
        <div class="promptSources"><el-button text :icon="IconPlus" :disabled="busy || libtv || purpose === 'design' || mediaReferenceCount > 0 || !!data.voice" :loading="uploadingReference" title="上传参考音频，不替换当前结果" aria-label="上传参考音频" @click="referenceFileInput?.click()">上传参考</el-button><input ref="referenceFileInput" type="file" accept="audio/*" hidden @change="uploadReference" /><el-button text :icon="IconLayoutGrid" :disabled="busy" @mousedown.prevent @click="speechInput?.insertText('@')">画布参考</el-button><el-button text :icon="IconBooks" :disabled="busy || !speechInput?.libraryAvailable" @mousedown.prevent @click="speechInput?.openLibrary()">预设提示词</el-button><el-button class="expandPrompt" text :icon="IconMaximize" title="展开编辑提示词" aria-label="展开编辑提示词" @mousedown.prevent @click="speechInput?.expand()" /></div>
        <referenceItem v-if="refList.length" v-model="refList" @preview="setReferencePreview" @remove="removeReference" />
        <div v-if="dramaMode" class="speechFields nodrag nopan nowheel" @pointerdown.stop @mousedown.stop @dblclick.stop @keydown.stop>
          <div v-if="dramaMode === 'design'" class="speechField">
            <span class="fieldLabel">音色设定 <small>角色声音</small></span>
            <el-input ref="voiceDescriptionInput" v-model="voiceDescription" type="textarea" :autosize="{ minRows: 2, maxRows: 4 }" :disabled="busy" aria-label="音色设定" placeholder="描述角色声音的厚薄、沙哑程度、年龄感等" resize="none" />
          </div>
          <div v-else class="voiceReference">
            <span class="fieldLabel">音色参考</span>
            <span>{{ referenceMentions.find(item => item.dataType === 'AUDIO')?.label || '连接角色音色；本项目生成的音频可自动读取原台词，其他音频在设置中填写转写' }}</span>
          </div>
          <div class="speechField">
            <span class="fieldLabel">演绎提示词 <small>本次表达</small></span>
            <el-input ref="performanceInput" v-model="performanceDirection" type="textarea" :autosize="{ minRows: 2, maxRows: 4 }" :disabled="busy" aria-label="演绎提示词" placeholder="例如：从容自信，语速自然，“专业小猫”略加重音" resize="none" />
          </div>
          <div class="speechHeading">
            <span class="fieldLabel">{{ dramaMode === 'design' ? '试音台词' : '台词内容' }}</span>
            <el-dropdown trigger="click" :disabled="busy" @command="insertDeliveryTag">
              <el-button text size="small" :disabled="busy" aria-label="插入演绎标签" @mousedown.prevent>插入演绎标签<icon-chevron-down :size="12" /></el-button>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item v-for="tag in deliveryTags" :key="tag.id" :command="tag.id">{{ tag.label }}</el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </div>
        </div>
        <promptInput ref="speechInput" v-model="data.promptModel" v-model:text="data.prompt" :references="referenceMentions" :materials="materialMentions" :selectMaterial="selectMaterialReference" :selectAsset="selectAssetReference" :ariaLabel="dramaMode ? dramaMode === 'design' ? '试音台词' : '台词内容' : '生成提示词'" :placeholder="mcpDesign ? '描述年龄感、音质、语气和节奏，生成中文试听片段，不会注册音色' : purpose === 'music' ? '描述音乐风格、乐器与节奏' : dramaMode ? '输入实际要说出的台词，可插入局部演绎标签' : '输入实际要朗读的文本，输入 @ 引用素材'" libraryKind="audio" :libraryLabel="node.data.label || '音频生成台词'" expandable hideControls />
        <div v-if="data.prompt" class="promptMeta">总字数 {{ Array.from(data.prompt).length }}</div>
        <div class="promptFooter">
          <modelSelect
            media
            :quote="mediaQuote"
            :loadLibTv="!models.some(item => item.providerId === 'libtvMcp')"
            :groups="modelGroups"
            :modelValue="selectedModel ? data.model : ''"
            class="modelSelect"
            :loading="modelsLoading"
            :disabled="busy"
            :placeholder="data.model && !modelsLoading ? '模型不可用' : '选择模型'"
            aria-label="音频生成模型"
            noDataText="请先在设置中添加音频模型"
            @update:modelValue="selectModel"
            @visibleChange="(visible: boolean) => visible && loadModels().catch(error => showNodeError(error, '模型读取失败'))">
            <template v-if="!selectedModel" #prefix><icon-music-bolt :size="17" /></template>
          </modelSelect>
          <span v-if="selectedModel?.audioOutput === 'automatic'" class="autoFormat">自动格式</span>
          <generationSettings v-else v-model:language="data.language" v-model:sampleRate="data.sampleRate" v-model:format="data.format" v-model:other="data.other" :model="selectedModel" :promptFields="promptFields" :disabled="busy || !selectedModel" />
          <div class="generationActions">
            <mediaPrice v-if="!generationCard && generationInput" :quote="mediaQuote" />
            <mediaGenerationButton
              :running="!!generationCard"
              :pendingRecovery="pendingRecovery"
              @stopWaiting="generationState.stopWaiting"
              action="生成音频"
              :disabled="costBlocked || cancelling || deleting || uploading || uploadingReference || transcribing || actions?.processing || (!generating && !pendingRecovery && (!generationPrompt || !selectedModel))"
              @click="startGeneration().catch(error => showNodeError(error, '音频生成失败'))" />
          </div>
        </div>
      </el-card>
      </div>
      </div>
    </template>
  </nodeSkeleton>
  <el-dialog v-model="voiceDialog" title="选择音色" width="min(640px, calc(100vw - 32px))" alignCenter appendToBody destroyOnClose>
    <div class="voicePicker nodrag nopan nowheel" @pointerdown.stop @mousedown.stop @keydown.stop>
      <el-input v-model="voiceQuery" placeholder="搜索模型音色" aria-label="搜索模型音色" clearable />
      <div class="voiceOptions"><label v-if="!requiresVoice"><input v-model="voiceChoice" type="radio" value="" :disabled="busy" />{{ mediaReferenceCount ? '使用已连接参考' : '自动音色' }}</label><label v-for="voice in filteredVoices" :key="voice.voice"><input v-model="voiceChoice" type="radio" :value="voice.voice" :disabled="busy || mediaReferenceCount > 0" />{{ voice.title }}</label></div>
      <p v-if="!selectedModel?.voices?.length">当前模型未提供预设音色。参考样音仅在模型支持时用于音色合成。</p>
      <el-button v-if="!libtv" :icon="IconFolder" :disabled="busy || mediaReferenceCount > 0 || !voiceLibraryAvailable" @click="voiceDialog = false; chooseVoiceReference()">从声音库选参考样音</el-button>
    </div>
    <template #footer><el-button @click="voiceDialog = false">取消</el-button><el-button type="primary" :disabled="busy || (requiresVoice && !voiceChoice) || !!voiceChoice && (mediaReferenceCount > 0 || !selectedModel?.voices?.some(voice => voice.voice === voiceChoice))" @click="data.voice = voiceChoice; voiceDialog = false">使用此音色</el-button></template>
  </el-dialog>
  <audioActions ref="actions" v-model:pcmOptions="pcmOptions" :file="outputFile" :src="previewUrl" :disabled="generating || deleting || uploading || transcribing" @pause="player?.pause()" />
</template>

<script setup lang="ts">
import { computed, onMounted, onScopeDispose, ref, shallowRef, watch } from "vue";
import { useVueFlow } from "@vue-flow/core";
import { ElButton, ElCard, ElDropdown, ElDropdownItem, ElDropdownMenu, ElInput, ElOption, ElPopover, ElSelect, ElDialog } from "element-plus";
import { IconChevronDown, IconGauge, IconMusicBolt, IconPlayerStop, IconScissors, IconTransfer, IconTextRecognition, IconUpload, IconMicrophone, IconMusic, IconWaveSine, IconWaveSquare, IconWorld, IconSparkles, IconPlus, IconLayoutGrid, IconBooks, IconMaximize, IconFolder } from "@tabler/icons-vue";
import { findNodeModel, getNodeModelIdentity, getNodeModelKey, isTypeCompatible, nodeSkeleton, nodeTools, useNode, useNodeInputs, useNodeModelMemory, useNodeModelSelection, z, type NodeAudioRequest, type NodeHandle, type NodeInputValue, type NodeMediaModel, type NodeMediaValue } from "@mydream/nodes-scaffold/runtime";
import { useNodePersistence } from "@mydream/nodes-scaffold/nodeDocument";
import { uploadNodeFile } from "@mydream/nodes-scaffold/workspaceFiles";
import { groupNodeModels } from "@mydream/node-shared/groupNodeModels";
import modelSelect from "@mydream/node-shared/modelSelect";
import { showNodeError } from "@mydream/node-shared/showNodeError";
import { useNodeGeneration } from "@mydream/node-shared/useNodeGeneration";
import { useAudioTranscription } from "@mydream/node-shared/useAudioTranscription";
import { useAudioPadding } from "@mydream/node-shared/useAudioPadding";
import audioPaddingSettings from "@mydream/node-shared/audioPaddingSettings";
import { getMediaMimeType } from "@mydream/node-shared/mediaTypes";
import type { PcmOptions } from "@mydream/node-shared/pcmPreview";
import { useNodeReferences } from "@mydream/node-shared/useNodeReferences";
import { getModelFormValues, useModelForm } from "@mydream/node-shared/useModelForm";
import audioPlayer from "@mydream/node-audio/audioPlayer";
import audioActions from "@mydream/node-audio/audioActions";
import mediaToolMenu from "@mydream/node-shared/mediaToolMenu";
import promptInput from "@mydream/node-shared/promptInput";
import referenceItem from "@mydream/node-shared/referenceItem";
import { mediaGenerationButton, mediaGenerationCard } from "@mydream/node-shared/mediaStudio";
import mediaEmpty from "@mydream/node-shared/mediaEmpty";
import mediaPrice from "@mydream/node-shared/mediaPrice";
import mediaHistory from "@mydream/node-shared/mediaHistory";
import { useMediaPrice } from "@mydream/node-shared/useMediaPrice";
import generationSettings from "./components/generationSettings.vue";
import { formatOptions, languageOptions, sampleRateOptions } from "./audioSettings";

defineOptions({
  inheritAttrs: false,
  icon: IconWaveSine,
  handles: [
    { id: "in", type: "target", dataType: ["IMAGE", "AUDIO", "STRING"], label: "图片或音频限1个，文本不限" },
    { id: "audio", type: "source", dataType: "AUDIO", label: "音频输出" },
  ] satisfies NodeHandle[],
});
const { id, node, nodeProps, nodeEvent, outputs, files, ai, updateNodeInternals } = useNode({ label: "音频生成", onModelsChanged: () => void refreshProviderModels() });
const audioPadding = useAudioPadding();
type PromptModel = NonNullable<InstanceType<typeof promptInput>["$props"]["modelValue"]>;
type AudioPurpose = "speech" | "design" | "music";
type AudioWorkspace = { prompt: string; promptModel: PromptModel; model: string; language: string; sampleRate: number; format: string; other: Record<string, unknown>; voice: string };
const data = computed(() => node.data as AudioWorkspace & { purpose: AudioPurpose; purposeDrafts?: Partial<Record<AudioPurpose, AudioWorkspace>> });
data.value.prompt ??= "";
data.value.promptModel ??= [];
data.value.model ??= "";
data.value.language ??= "zh-CN";
data.value.sampleRate ??= 24000;
data.value.format ??= "wav";
data.value.other ??= {};
data.value.voice ??= "";
data.value.purpose ??= data.value.model === getNodeModelKey({ providerId: "localEngines", modelId: "drama3Design" }) ? "design" : "speech";
const purpose = computed(() => data.value.purpose);
const { refList, referenceMentions, materialMentions, selectMaterialReference, selectAssetReference, selectVoiceReference, voiceLibraryAvailable, setReferencePreview, removeReference } = useNodeReferences();
const mediaReferenceCount = computed(() => refList.value.filter(item => item.dataType === "AUDIO" || item.dataType === "IMAGE").length);
const flow = useVueFlow();
const nodePersistence = useNodePersistence();
const uploadingReference = ref(false);
const referenceFileInput = ref<HTMLInputElement>();
const voiceDescriptionInput = ref<InstanceType<typeof ElInput>>();
const performanceInput = ref<InstanceType<typeof ElInput>>();
const voiceDialog = ref(false), voiceQuery = ref(""), voiceChoice = ref("");
const models = shallowRef<NodeMediaModel[]>([]);
const modelsLoading = ref(false);
const uploading = ref(false);
const deleting = ref(false);
const toolMenu = ref<InstanceType<typeof mediaToolMenu>>();
const player = ref<InstanceType<typeof audioPlayer>>();
const actions = ref<InstanceType<typeof audioActions>>();
const outputFile = computed(() => outputs.value.audio?.dataType === "AUDIO" ? outputs.value.audio.value : undefined);
const pcmOptions = ref<Partial<PcmOptions>>({});
watch(() => outputFile.value?.url, () => { player.value?.pause(); pcmOptions.value = {}; }, { flush: "sync" });
const { processing: transcribing, transcribe, cancel: cancelTranscription, cancelAndWait: cancelTranscriptionAndWait } = useAudioTranscription(outputFile);
let disposed = false;
let generationController: AbortController | undefined;
let generation: Promise<void> | undefined;
let modelsRequest: Promise<void> | undefined;
let modelsRefreshPending = false;
const selectedModel = useNodeModelSelection(models, computed({ get: () => data.value.model, set: value => { data.value.model = value; } }));
const dramaMode = computed(() => selectedModel.value?.providerId === "localEngines"
  ? selectedModel.value.modelId === "drama3Design" ? "design" : selectedModel.value.modelId === "drama3Clone" ? "clone" : undefined
  : undefined);
function isVoiceDesign(model?: NodeMediaModel) {
  return model?.providerId === "libtvMcp" && model.modelId === "minimax-voice-design";
}
const mcpDesign = computed(() => isVoiceDesign(selectedModel.value));
const requiresVoice = computed(() => selectedModel.value?.providerId === "libtvMcp" && !!selectedModel.value.voices?.length);
function modelPurpose(model: NodeMediaModel): AudioPurpose {
  if (isVoiceDesign(model) || (model.providerId === "localEngines" && model.modelId === "drama3Design")) return "design";
  return model.audioPurpose ?? "speech";
}
const musicAvailable = computed(() => purpose.value === "music" || models.value.some(model => modelPurpose(model) === "music"));
const libtv = computed(() => selectedModel.value?.providerId === "libtv" || selectedModel.value?.providerId === "libtvMcp");
const designAvailable = computed(() => purpose.value === "design" || models.value.some(model => modelPurpose(model) === "design"));
const languageLabel = computed(() => languageOptions.find(item => item.value === data.value.language)?.label ?? data.value.language);
const voiceLabel = computed(() => selectedModel.value?.voices?.find(item => item.voice === data.value.voice)?.title || (data.value.voice ? "音色暂不可用" : requiresVoice.value ? "选择系统音色" : referenceMentions.value.find(item => item.dataType === "AUDIO")?.label || "自动"));
const filteredVoices = computed(() => (selectedModel.value?.voices ?? []).filter(voice => `${voice.title} ${voice.voice}`.toLowerCase().includes(voiceQuery.value.toLowerCase().trim())));
function openVoicePicker() { if (busy.value) return; voiceChoice.value = data.value.voice; voiceQuery.value = ""; voiceDialog.value = true; player.value?.pause(); }
async function chooseVoiceReference() {
  if (busy.value || purpose.value === "design" || mediaReferenceCount.value) return;
  player.value?.pause();
  try { if (await selectVoiceReference()) data.value.voice = ""; }
  catch (error) { showNodeError(error, "选择参考样音失败"); }
}
const promptFields = computed(() => dramaMode.value ? ["voiceDescription", "direction"] : []);
const voiceDescription = computed({ get: () => String(data.value.other.voiceDescription ?? ""), set: value => { data.value.other = { ...data.value.other, voiceDescription: value }; } });
const performanceDirection = computed({ get: () => String(data.value.other.direction ?? ""), set: value => { data.value.other = { ...data.value.other, direction: value }; } });
const speechInput = ref<InstanceType<typeof promptInput>>();
const deliveryTags = [
  { id: "whisper", label: "局部低声", prefix: "<whisper>", suffix: "</whisper>" },
  { id: "emphasis", label: "局部强调", prefix: "<emphasis>", suffix: "</emphasis>" },
  { id: "slow", label: "局部放慢", prefix: "<slow>", suffix: "</slow>" },
  { id: "fast", label: "局部加快", prefix: "<fast>", suffix: "</fast>" },
  { id: "laugh", label: "笑声", prefix: "[laughs] ", suffix: "" },
  { id: "sigh", label: "叹气", prefix: "[sighs] ", suffix: "" },
  { id: "pause", label: "停顿", prefix: "[pause] ", suffix: "" },
];
async function insertDeliveryTag(id: string) {
  if (busy.value || !dramaMode.value) return;
  const tag = deliveryTags.find(item => item.id === id);
  if (!tag) return;
  try { await speechInput.value?.insertText(tag.prefix, tag.suffix); }
  catch (error) { showNodeError(error, "插入演绎标签失败"); }
}
const modelMemory = useNodeModelMemory("audio");
useModelForm(data, selectedModel);
const modelGroups = computed(() => groupNodeModels(models.value.filter(model => modelPurpose(model) === purpose.value), selectedModel.value));
function switchPurpose(next: AudioPurpose) {
  if (busy.value || pendingRecovery.value || next === purpose.value || next === "design" && !designAvailable.value) return;
  const { prompt, promptModel, model, language, sampleRate, format, other, voice } = data.value;
  data.value.purposeDrafts = { ...data.value.purposeDrafts, [purpose.value]: JSON.parse(JSON.stringify({ prompt, promptModel, model, language, sampleRate, format, other, voice })) };
  const stored = data.value.purposeDrafts[next];
  const initial = models.value.find(model => modelPurpose(model) === next);
  data.value.purpose = next;
  Object.assign(data.value, stored ? JSON.parse(JSON.stringify(stored)) : { prompt: "", promptModel: [], model: initial ? getNodeModelKey(initial) : "", language: "zh-CN", sampleRate: 24000, format: "wav", other: {}, voice: "" });
  voiceDialog.value = false;
}
const generationPrompt = computed(() => [data.value.prompt.trim(), ...refList.value.flatMap((item, index) =>
  item.dataType === "STRING" && item.value?.trim() ? [`参考 ${index + 1}：\n${item.value.trim()}`] : [])].filter(Boolean).join("\n\n"));
const generationInput = computed<Omit<NodeAudioRequest, "directory"> | undefined>(() => {
  const choice = selectedModel.value;
  if (!choice) return;
  return {
    ...getNodeModelIdentity(choice),
    prompt: generationPrompt.value,
    language: purpose.value === "music" || mcpDesign.value || requiresVoice.value ? undefined : data.value.language,
    sampleRate: choice.audioOutput === "automatic" ? undefined : data.value.sampleRate,
    minimumAudioDuration: audioPadding.minimumDuration.value,
    format: choice.audioOutput === "automatic" ? undefined : data.value.format,
    voice: data.value.voice || undefined,
    other: Object.keys(data.value.other).length ? { ...data.value.other } : undefined,
    outputDirectory: `assets/${id}`,
    images: refList.value.flatMap(item => item.dataType === "IMAGE" && item.value ? [{ path: item.value.url, mimeType: item.value.mimeType }] : []),
    audios: refList.value.flatMap(item => item.dataType === "AUDIO" && item.value ? [{ path: item.value.url, mimeType: item.value.mimeType }] : []),
  };
});
const mediaQuote = useMediaPrice(ai, "audio", () => generationInput.value, () => selectedModel.value?.supportsPrice === true);
const generationState = useNodeGeneration(outputs, () => generationController?.abort(), { ai, models, quote: mediaQuote });
const { generating, costBlocked, pendingRecovery, cancelling } = generationState;
const generationCard = computed(() => generationState.generationCard("audio"));
const busy = computed(() => generating.value || uploading.value || uploadingReference.value || deleting.value || transcribing.value || !!actions.value?.processing);
nodeEvent.on("paste", async (files, canCommit) => {
  if (files.length !== 1 || !getMediaMimeType(files[0]!).startsWith("audio/")) return false;
  if (busy.value || disposed) throw new Error("音频处理中，请稍后粘贴");
  player.value?.pause();
  await setAudioFile(files[0]!, canCommit);
  return true;
});
watch(busy, value => { if (!value && modelsRefreshPending) void refreshProviderModels(); });
const previewUrl = files.useFileUrl(outputFile, error => showNodeError(error, "音频读取失败"));

function referencesAllowed(values: NodeInputValue[]) {
  return values.filter(item => isTypeCompatible(item.dataType, ["IMAGE", "AUDIO"])).length <= 1;
}

const inputs = useNodeInputs();
nodeEvent.on("canConnect", (connection, context) => {
  const values = inputs.getConnectionValues("in", connection, context);
  return referencesAllowed(values) && (purpose.value !== "design" || values.every(item => item.dataType === "STRING"));
});

onMounted(() => {
  window.addEventListener("myDream:plugin-installed", refreshProviderModels);
  window.addEventListener("myDream:provider-config-changed", refreshProviderModels);
  void refreshProviderModels();
});
onScopeDispose(() => {
  disposed = true;
  window.removeEventListener("myDream:plugin-installed", refreshProviderModels);
  window.removeEventListener("myDream:provider-config-changed", refreshProviderModels);
  generationController?.abort();
});

async function refreshProviderModels(event?: Event) {
  if (event?.type === "myDream:plugin-installed" && (event as CustomEvent<{ type?: string }>).detail?.type !== "provider") return;
  modelsRefreshPending = true;
  if (disposed || busy.value) return;
  try {
    await modelsRequest;
    if (disposed || busy.value) return;
    modelsRefreshPending = false;
    await loadModels();
  } catch (error) {
    if (!disposed) showNodeError(error, "模型读取失败");
  }
}

function loadModels() {
  if (modelsRequest) return modelsRequest;
  modelsLoading.value = true;
  modelsRequest = ai.getMediaModels().then(items => {
    if (disposed) return;
    if (busy.value) {
      modelsRefreshPending = true;
      return;
    }
    models.value = items.filter(item => item.type === "audio");
    const configured = findNodeModel(models.value, data.value.model);
    if (configured) data.value.purpose = modelPurpose(configured);
    // ACT: 仅空配置选择默认模型（优先上次手动选择的），临时不可用的模型保持原选择，避免静默换供应商。
    if (!data.value.model) {
      const remembered = findNodeModel(models.value, modelMemory.get());
      const choice = remembered && modelPurpose(remembered) === purpose.value ? remembered : modelGroups.value[0]?.models[0];
      data.value.model = choice ? getNodeModelKey(choice) : "";
    }
  }).finally(() => {
    modelsLoading.value = false;
    modelsRequest = undefined;
  });
  return modelsRequest;
}

function selectModel(value: string) {
  if (value !== data.value.model) data.value.voice = "";
  data.value.model = value;
  if (value) modelMemory.set(value);
}

async function startGeneration() {
  if (cancelling.value) throw new Error("任务正在取消，请稍后重试");
  if (busy.value || disposed) throw new Error("音频正在处理或节点已关闭，请稍后重试");
  if (pendingRecovery.value) {
    generation = generationState.resume().catch(error => showNodeError(error, "音频任务复查失败"));
    return { status: "generating" };
  }
  const input = generationInput.value;
  if (!input) throw new Error("请先选择音频模型");
  if (requiresVoice.value && !data.value.voice) { openVoicePicker(); throw new Error("请先选择一个系统音色"); }
  if (data.value.voice && !selectedModel.value?.voices?.some(voice => voice.voice === data.value.voice)) throw new Error("所选模型音色已不可用，请重新选择音色");
  if (data.value.voice && mediaReferenceCount.value) throw new Error("模型音色与参考素材不能同时使用，请选择一种音色来源");
  if (libtv.value && mediaReferenceCount.value) throw new Error("当前 LibTV 音频模型仅支持文本输入");
  if (purpose.value === "design" && mediaReferenceCount.value) throw new Error("音色设计不使用参考素材，请先移除已连接的图片或音频参考");
  if (!generationPrompt.value) throw new Error("请输入生成提示词或待朗读文本");
  if (input.minimumAudioDuration && input.format === "pcm") throw new Error("自动补静音请使用 WAV 等封装格式，或先关闭补静音再生成裸 PCM");
  if (!referencesAllowed(refList.value)) throw new Error("图片和音频不能同时引用，且合计最多引用一个；文本数量不限");
  if (refList.value.some(item => item.value === undefined)) throw new Error("引用节点暂无内容，请先补充引用内容");
  if (!languageOptions.some(item => item.value === data.value.language) || !sampleRateOptions.includes(data.value.sampleRate) || !formatOptions.includes(data.value.format)) throw new Error("请重新选择有效的语种、采样率和输出格式");
  const controller = new AbortController();
  generationController = controller;
  generation = generationState.run(async directory => {
    const [result] = await generationState.generate("audio", { ...input, directory }, controller.signal);
    controller.signal.throwIfAborted();
    if (!result) throw new Error("供应商未返回音频");
    outputs.value.audio = { dataType: "AUDIO", value: { url: result.path, mimeType: result.mimeType } };
  }).catch(error => showNodeError(error, "音频生成失败")).finally(() => {
    generationController = undefined;
  });
  return { status: "generating" };
}

function selectHistoryAudio(file: NodeMediaValue) { if (!busy.value) { player.value?.pause(); outputs.value.audio = { dataType: "AUDIO", value: file }; } }

async function uploadReference(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file || busy.value || purpose.value === "design" || mediaReferenceCount.value || data.value.voice) return;
  const context = nodePersistence?.();
  if (!context) return void showNodeError("当前节点没有工作区上下文", "上传参考音频失败");
  const model = data.value.model;
  uploadingReference.value = true;
  try {
    const mimeType = getMediaMimeType(file);
    if (!mimeType.startsWith("audio/")) throw new Error("请选择音频文件");
    if (!file.size || file.size > 100 * 1024 * 1024) throw new Error("参考音频不能为空且不能超过 100 MB");
    if (!flow.nodeTypes?.value?.["remote-audioNode"]) throw new Error("请先安装并启用音频素材节点");
    const sourceId = crypto.randomUUID();
    const url = await uploadNodeFile(files.getWorkspaceFiles(), sourceId, file);
    const current = nodePersistence?.();
    if (disposed || flow.findNode(id) !== node || current?.directory !== context.directory || current?.canvasPath !== context.canvasPath) return;
    if (data.value.purpose !== "speech" || mediaReferenceCount.value || data.value.voice || data.value.model !== model) throw new Error("音色或参考配置已变化，请重新上传参考音频");
    flow.addNodes({ id: sourceId, type: "remote-audioNode", position: { x: node.position.x - 440, y: node.position.y }, data: { label: file.name, outputs: { audio: { dataType: "AUDIO", value: { url, mimeType } } } } });
    flow.addEdges({ id: crypto.randomUUID(), source: sourceId, sourceHandle: "audio", target: id, targetHandle: "in" });
  } catch (error) { if (!disposed) showNodeError(error, "上传参考音频失败"); }
  finally { uploadingReference.value = false; }
}

async function setAudioFile(file: File, canCommit?: () => boolean): Promise<string | void> {
  if (canCommit && !canCommit()) return;
  if (busy.value || disposed) return;
  const mimeType = getMediaMimeType(file);
  if (!mimeType.startsWith("audio/")) return void showNodeError("请选择音频文件", "音频替换失败");
  if (!file.size || file.size > 100 * 1024 * 1024) return void showNodeError("音频不能为空且不能超过 100 MB", "音频替换失败");
  uploading.value = true;
  try {
    const workspace = files.getWorkspaceFiles();
    const url = await files.uploadFile(file);
    if (canCommit && (disposed || !canCommit())) return;
    if (disposed) {
      await workspace.remove(url);
      return;
    }
    // ACT: 替换不删除旧音频，保留复制节点与撤销记录的文件引用。
    const padded = await audioPadding.padFile({ url, mimeType });
    if (disposed || canCommit && !canCommit()) return;
    outputs.value.audio = { dataType: "AUDIO", value: padded };
    return padded.url;
  } catch (error) {
    showNodeError(error, "音频替换失败");
  } finally {
    uploading.value = false;
  }
}

async function padCurrentAudio() {
  if (busy.value || !outputFile.value) return;
  const source = outputFile.value;
  uploading.value = true;
  player.value?.pause();
  try {
    const padded = await audioPadding.padFile(source, audioPadding.seconds.value, pcmOptions.value);
    if (!disposed && outputFile.value === source) outputs.value.audio = { dataType: "AUDIO", value: padded };
  } catch (error) { showNodeError(error, "补静音失败"); }
  finally { uploading.value = false; }
}

nodeEvent.on("save", reason => {
  if (uploading.value || uploadingReference.value || (reason === "reload" && busy.value)) throw new Error("音频处理中，请完成或取消后再刷新节点");
});
nodeEvent.on("delete", async () => {
  if (uploading.value || uploadingReference.value) throw new Error("音频正在上传，请稍后删除节点");
  deleting.value = true;
  try {
    await generationState.cancel(false);
    await Promise.all([generation, actions.value?.cancelAndWait(), cancelTranscriptionAndWait()]);
    await files.removeNodeFiles();
  } finally {
    deleting.value = false;
  }
});

function getConfig() {
  return {
    config: { providerId: selectedModel.value?.providerId ?? "", modelId: selectedModel.value?.modelId ?? "", purpose: purpose.value, voice: data.value.voice, language: data.value.language, sampleRate: data.value.sampleRate, format: data.value.format, other: { ...data.value.other } },
    models: models.value,
    languages: languageOptions,
    sampleRates: sampleRateOptions,
    formats: formatOptions,
    audioPadding: { minimumDuration: audioPadding.minimumDuration.value, targetSeconds: audioPadding.seconds.value, scope: "当前浏览器全部音频节点，持久保存" },
    inputLimits: { text: "unlimited", imageOrAudio: 1 },
  };
}

nodeTools.register({
  name: "getConfig",
  description: "读取此音频生成节点的配置、自定义配置 other、可选音频模型、语种、采样率、输出格式与输入数量限制，models 中的 rules 声明自定义字段，不含密钥；文本不限，图片与音频互斥且合计最多一个，具体模型能力由供应商校验",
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
  description: "修改音频生成模型、语种、采样率、格式或自定义配置 other；先用 getConfig 查询选项，providerId 与 modelId 必须同时提供；other 按目标模型 rules 的 field 和值要求填写，仅更新传入字段，其余保留，切换模型时使用新模型默认值；不修改提示词、不启动生成",
  parameters: z.strictObject({
    providerId: z.string().min(1).optional(),
    modelId: z.string().min(1).optional(),
    voice: z.string().optional(),
    language: z.string().optional(),
    sampleRate: z.number().int().positive().optional(),
    format: z.string().optional(),
    other: z.record(z.string(), z.json()).optional(),
  }).refine(args => (args.providerId === undefined) === (args.modelId === undefined), "providerId 与 modelId 必须同时提供"),
  async execute(args, { signal }) {
    signal?.throwIfAborted();
    if (busy.value || disposed) throw new Error("音频正在处理或节点已关闭，请稍后修改配置");
    await loadModels();
    signal?.throwIfAborted();
    if (busy.value || disposed) throw new Error("音频正在处理或节点已关闭，请稍后修改配置");
    const choice = args.modelId === undefined ? selectedModel.value : findNodeModel(models.value, { providerId: args.providerId ?? "", modelId: args.modelId });
    if (!choice) throw new Error("请选择 getConfig 返回的有效音频模型");
    if (args.language !== undefined && !languageOptions.some(item => item.value === args.language)) throw new Error("请选择 getConfig 返回的有效语种");
    if (args.sampleRate !== undefined && !sampleRateOptions.includes(args.sampleRate)) throw new Error("请选择 getConfig 返回的有效采样率");
    if (args.format !== undefined && !formatOptions.includes(args.format)) throw new Error("请选择 getConfig 返回的有效输出格式");
    const other = getModelFormValues(choice, choice === selectedModel.value ? data.value.other : {}, args.other);
    if (args.voice && !choice.voices?.some(voice => voice.voice === args.voice)) throw new Error("当前模型不支持该音色，请使用 models.voices 中的音色标识");
    data.value.voice = args.voice ?? (choice === selectedModel.value ? data.value.voice : "");
    data.value.model = getNodeModelKey(choice);
    data.value.purpose = modelPurpose(choice);
    if (args.language !== undefined) data.value.language = args.language;
    if (args.sampleRate !== undefined) data.value.sampleRate = args.sampleRate;
    if (args.format !== undefined) data.value.format = args.format;
    data.value.other = other;
    return getConfig();
  },
});
nodeTools.register({
  name: "setPrompt",
  description: "修改此节点的音频生成提示词或待朗读文本，仅接收 prompt，支持 {{ref 1}} 等参考标记；语种 language、采样率 sampleRate、格式 format 等配置须先用 node:getConfig 查询能力，再单独调用 node:setConfig；不启动生成",
  parameters: z.strictObject({ prompt: z.string() }),
  execute({ prompt }) {
    if (deleting.value || disposed) throw new Error("节点正在删除或已关闭，请稍后修改");
    data.value.prompt = prompt;
    data.value.promptModel = prompt.split("\n").map(text => [{ type: "Write", text }]);
    return { prompt };
  },
});
nodeTools.register({
  name: "generateAudio",
  description: "使用当前提示词、模型、语种、采样率、格式和可选参考图片或音频启动后台生成；图片与音频互斥且合计最多一个，文本不限；立即返回已开始，用 getGenerationStatus 查询结果、cancelGeneration 停止",
  parameters: z.strictObject({}),
  execute(_args, { signal }) {
    signal?.throwIfAborted();
    return startGeneration();
  },
});
</script>

<style scoped lang="scss">
.audioStudio {
  :deep(.titleBar) { padding: 0 3px 6px; gap: 5px; font-size: 12px; color: var(--el-text-color-secondary); }
  :deep(.contentCard) { border-radius: 12px; background: var(--el-fill-color-light); }
  :deep(.topSlot) { bottom: calc(100% + 36px); }
  :deep(.mediaToolbar) { border-radius: 12px; background: var(--el-bg-color-overlay); box-shadow: 0 6px 20px #0002;
    > .el-card__body { padding: 4px !important; }
    .el-button { height: 28px; min-width: 28px; padding: 0 7px; font-size: 12px; }
  }
  :deep(.el-loading-mask) { border-radius: 12px; }
}
.audioCreation {
  display: grid; grid-template-columns: 118px minmax(0, 1fr); gap: 4px; align-items: start;
  .autoFormat { font-size: 12px; color: var(--el-text-color-secondary); }
  .purposeTabs { display: grid; gap: 4px; padding: 8px 6px; border: 1px solid var(--el-border-color-lighter); border-radius: 22px; background: var(--el-bg-color-overlay);
    button { display: flex; align-items: center; gap: 6px; width: 100%; height: 38px; padding: 0 10px; border: 0; border-radius: 18px; background: transparent; color: var(--el-text-color-secondary); font: inherit; font-size: 12px; cursor: pointer;
      &.selected { background: var(--el-fill-color-darker); color: var(--el-text-color-primary); }
      &:disabled { opacity: .4; cursor: not-allowed; }
    }
  }
}
.creationPanel { min-width: 0; padding: 6px; border: 1px solid var(--el-border-color-lighter); border-radius: 22px; background: var(--el-bg-color-overlay); box-shadow: 0 8px 28px #0002;
  .voiceCards { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 5px; margin-bottom: 7px;
    > span { min-width: 0; }
    button { display: flex; align-items: center; gap: 8px; width: 100%; height: 48px; padding: 0 10px; border: 0; border-radius: 15px; background: var(--el-fill-color); color: var(--el-text-color-primary); font: inherit; text-align: left; cursor: pointer;
      &:disabled { color: var(--el-text-color-placeholder); cursor: not-allowed; }
      svg { flex-shrink: 0; } span { min-width: 0; } small { display: block; font-size: 10px; color: var(--el-text-color-secondary); } strong { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; font-weight: 500; }
    }
  }
}
.voicePicker { .voiceOptions { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; max-height: 280px; overflow-y: auto; margin: 12px 0; label { display: flex; gap: 6px; align-items: center; padding: 10px; border: 1px solid var(--el-border-color); border-radius: 8px; font-size: 13px; } } p { color: var(--el-text-color-secondary); font-size: 12px; } }
.audioContent {
  position: relative;
  .previewCorner { position: absolute; top: 5px; right: 5px; z-index: 2; display: flex; gap: 3px;
    :deep(.el-button) { margin: 0; min-width: 25px; width: 25px; height: 25px; padding: 4px; border-radius: 7px; background: #0007; color: #eee; font-size: 0; }
    :deep(.el-button > span:not(.el-icon)) { display: none; }
    :deep(.el-button .el-icon) { margin: 0; font-size: 14px; }
  }
  .audioPreview {
    box-sizing: border-box;
    padding: 11px;
    :deep(.waveformPanel) {
      border-radius: 12px;
      padding: 4px 12px;
      .waveformTrack { height: 72px; }
      .waveform { fill: var(--el-text-color-placeholder); }
      .waveform.played { fill: var(--el-text-color-primary); }
      .playhead { background: #ea473d; &::before { display: none; } }
    }
    :deep(.playerControls) {
      display: grid;
      grid-template-columns: 1fr auto 1fr;
      gap: 6px;
      padding: 10px 10px 0;
      position: relative;
      .playButton {
        grid-area: 1 / 2;
        color: var(--el-text-color-primary);
        background: transparent;
        border: 0;
        font-size: 18px;
        &:hover { background: var(--el-fill-color-dark); }
      }
      .timeLabel { display: contents; }
      .currentTime { grid-area: 1 / 1; }
      .totalTime { grid-area: 1 / 3; justify-self: end; }
      .volumeControl {
        position: absolute;
        right: 0;
        bottom: 2px;
        border-radius: 12px;
        background: var(--el-bg-color);
        opacity: 0;
        .volumeInput { width: 42px; }
      }
      &:hover, &:focus-within {
        .totalTime { opacity: 0; }
        .volumeControl { opacity: 1; }
      }
    }
  }
  position: relative;
  min-height: 144px;
  display: flex;
  align-items: center;

  .nodeSkeleton.resized & {
    height: 100%;
    min-height: 0;
    align-items: flex-start;

    .audioEmpty { height: 100%; }
  }

  .audioPreview { display: block; width: 100%; border-radius: var(--el-border-radius-base); }
  .audioEmpty { height: 230px; }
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
  :deep(.settingsButton) { height: 28px; padding: 4px 6px; font-size: 11px; }
  .promptMeta { margin: 3px 0 6px; text-align: right; color: var(--el-text-color-placeholder); font-size: 11px; font-variant-numeric: tabular-nums; }
  .speechFields {
    display: flex;
    flex-direction: column;
    gap: 10px;
    .fieldLabel { display: flex; align-items: center; gap: 8px; color: var(--el-text-color-regular); font-size: 12px; font-weight: 500; }
    small { color: var(--el-text-color-placeholder); font-size: 11px; font-weight: normal; }
    .speechField {
      display: flex; flex-direction: column; gap: 6px;
      :deep(.el-textarea__inner) { background: var(--el-fill-color-light); box-shadow: none; padding: 8px 10px; font-size: 13px; line-height: 1.6; }
      :deep(.el-textarea__inner:focus) { box-shadow: 0 0 0 1px var(--el-color-primary) inset; }
    }
    .voiceReference { display: flex; align-items: baseline; gap: 10px; font-size: 12px; color: var(--el-text-color-secondary); .fieldLabel { flex-shrink: 0; } }
    .speechHeading { display: flex; align-items: center; justify-content: space-between; border-top: 1px solid var(--el-border-color-lighter); padding-top: 8px; :deep(.el-button) { padding: 3px 0; height: 22px; gap: 4px; font-size: 12px; } }
  }
  .promptFooter {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-wrap: wrap;

    .modelSelect { width: 200px; min-width: 0; }
    .generationActions {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-left: auto;
    }
  }
}
</style>

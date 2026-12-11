<template>
  <workspaceLibraryPanel v-model="visible" class="voiceLibraryDrawer" title="声音库" :embedded="embedded">
    <section class="voiceLibrary" @keydown="copyShortcut">
      <header class="libraryHeader">
        <div class="libraryHeading"><h2><icon-microphone :size="20" />声音库</h2><span class="resultCount">{{ filtered.length }} / {{ library.voices.value.length }} 条</span><span v-if="selected" class="selectionHint">{{ copying ? '正在复制音频…' : 'Ctrl+C 复制选中音频' }}</span></div>
        <div class="headerActions"><a :href="voiceAssetUrl('sourceNotice.md', true)" download>来源与许可</a><el-button v-if="!embedded" text circle aria-label="关闭声音库" @click="visible = false"><icon-x :size="19" /></el-button></div>
      </header>
      <div class="libraryToolbar">
        <el-input v-model="query" placeholder="搜索名称、声线 ID、来源、语言或方言" aria-label="搜索音色" clearable><template #prefix><icon-search :size="16" /></template></el-input>
        <el-select v-model="sort" aria-label="音色排序"><el-option v-for="option in sortOptions" :key="option.value" :value="option.value" :label="option.label" /></el-select>
      </div>
      <el-alert v-if="library.error.value" :title="library.error.value" type="error" :closable="false" showIcon><el-button text @click="library.load()">重试</el-button></el-alert>
      <div class="libraryBody" v-loading="library.loading.value">
        <aside class="filterSidebar" aria-label="音色分类">
          <el-button class="clearFilters" text @click="clearFilters">重置筛选</el-button>
          <section v-for="facet in facetDefinitions" :key="facet.key" class="facetSection">
            <h3>{{ facet.label }}</h3>
            <button type="button" :class="{ active: !filters[facet.key] }" @click="filters[facet.key] = ''">全部<span>{{ facetPool(facet.key).length }}</span></button>
            <button v-for="option in facetOptions(facet.key)" :key="option.value" type="button" :class="{ active: filters[facet.key] === option.value }" @click="filters[facet.key] = option.value">{{ displayLabel(option.value) }}<span>{{ option.count }}</span></button>
          </section>
        </aside>
        <div ref="resultsElement" class="voiceResults" @scroll.passive="loadMore">
          <div class="voiceGrid">
            <article v-for="voice in displayed" :key="voice.id" class="voiceCard" tabindex="0" :aria-label="`${voice.name}${selectedId === voice.id ? '，已选中' : ''}`" :aria-current="selectedId === voice.id ? 'true' : undefined" :class="{ selected: selectedId === voice.id, playing: selectedId === voice.id && playing }" @click="selectVoice(voice, $event)" @keydown.enter.self.prevent="selectVoice(voice, $event)" @keydown.space.self.prevent="selectVoice(voice, $event)">
              <div class="cardHeading"><el-button class="playVoice" circle :aria-label="`${selectedId === voice.id && playing ? '暂停' : '试听'} ${voice.name}`" @click.stop="playVoice(voice)"><icon-player-pause v-if="selectedId === voice.id && playing" :size="19" /><icon-player-play v-else :size="19" /></el-button><h3>{{ voice.name }}</h3><span class="duration">{{ formatTime(voice.duration) }}</span></div>
              <div class="voiceTags"><el-tag size="small">{{ voice.lang }}</el-tag><el-tag size="small" type="info">{{ displayLabel(voice.gender) }}</el-tag><el-tag size="small" type="info">{{ displayLabel(voice.age) }}</el-tag></div>
              <p class="voiceOrigin">{{ voice.origin }} · {{ voice.format.toUpperCase() }}</p>
              <p v-if="hasTone(voice)" class="voiceTone" :title="voice.tone">{{ voice.tone }}</p>
              <div class="cardActions" @click.stop><el-button v-if="hasTone(voice)" text size="small" @click="copy(voice.tone, '已复制声线 ID')">复制声线 ID</el-button><el-button text size="small" @click="copy(`voiceLibrary/${voice.file}`, '已复制素材路径')">复制素材路径</el-button><a :href="voiceAssetUrl(voice.file)" :download="`${voice.name}.${voice.format}`">下载</a></div>
              <details class="sourceDetails" @click.stop><summary>来源与说明</summary><p>来源：{{ voice.source }}</p><p>{{ voice.license }}</p><p class="originalFile">原文件：{{ voice.originalFile }}</p></details>
            </article>
          </div>
          <el-empty v-if="!library.loading.value && !filtered.length && !library.error.value" description="没有符合条件的音色" />
          <el-button v-if="displayed.length < filtered.length" class="loadMore" @click="visibleLimit += 60">加载更多（已显示 {{ displayed.length }} / {{ filtered.length }}）</el-button>
        </div>
      </div>
      <footer v-show="selected" class="voicePlayer">
        <div class="playerIdentity"><strong>{{ selected?.name }}</strong><span>{{ selected ? [selected.lang, displayLabel(selected.gender), selected.origin].join(' · ') : '' }}</span></div>
        <div class="playerSteps"><el-button text circle aria-label="上一条音色" :disabled="!filtered.length" @click="step(-1)"><icon-player-track-prev :size="18" /></el-button><el-button text circle aria-label="下一条音色" :disabled="!filtered.length" @click="step(1)"><icon-player-track-next :size="18" /></el-button></div>
        <audio ref="audioElement" :src="visible && selected ? voiceAssetUrl(selected.file) : undefined" controls preload="none" :loop="loop" @play="playing = true" @pause="playing = false" @ended="ended" @error="audioError" />
        <div class="playerOptions"><el-checkbox v-model="continuous">连续试听</el-checkbox><el-checkbox v-model="loop">单曲循环</el-checkbox><el-button v-if="selectable" type="primary" :loading="selecting" :disabled="!selected || selecting || !!(canSelect && selected && !canSelect(selected))" @click="useSelected">作为参考</el-button></div>
      </footer>
    </section>
  </workspaceLibraryPanel>
</template>

<script setup lang="ts">
import { computed, nextTick, onScopeDispose, reactive, ref, watch } from "vue";
import { ElAlert, ElButton, ElCheckbox, ElEmpty, ElInput, ElMessage, ElOption, ElSelect, ElTag, vLoading } from "element-plus";
import { IconMicrophone, IconPlayerPause, IconPlayerPlay, IconPlayerTrackNext, IconPlayerTrackPrev, IconSearch, IconX } from "@tabler/icons-vue";
import { useVoiceLibraryStore, voiceAssetUrl, type LibraryVoice } from "@/stores/voiceLibrary";
import { copyAudioAsset } from "@/lib/audioClipboard";
import workspaceLibraryPanel from "./workspaceLibraryPanel.vue";

const props = defineProps<{ embedded?: boolean; selectable?: boolean; selecting?: boolean; canSelect?: (voice: LibraryVoice) => boolean }>();
const emit = defineEmits<{ select: [voice: LibraryVoice] }>();
const visible = defineModel<boolean>({ required: true });
const library = useVoiceLibraryStore();
type FacetKey = "lang" | "gender" | "age" | "origin";
const facetDefinitions: { key: FacetKey; label: string }[] = [{ key: "lang", label: "语言 / 方言" }, { key: "gender", label: "性别" }, { key: "age", label: "年龄" }, { key: "origin", label: "来源" }];
const filters = reactive<Record<FacetKey, string>>({ lang: "", gender: "", age: "", origin: "" });
const query = ref(""), sort = ref("default"), visibleLimit = ref(60), selectedId = ref("");
const playing = ref(false), continuous = ref(false), loop = ref(false), copying = ref(false);
const audioElement = ref<HTMLAudioElement>(), resultsElement = ref<HTMLElement>();
const sortOptions = [{ value: "default", label: "原库顺序" }, { value: "name", label: "名称排序" }, { value: "durationAsc", label: "时长：短 → 长" }, { value: "durationDesc", label: "时长：长 → 短" }];
const displayLabel = (value: string) => value === "未细分" ? "未标注" : value;
const hasTone = (voice: LibraryVoice) => !!voice.tone && voice.tone !== "来源未列";
const searched = computed(() => {
  const needle = query.value.trim().toLowerCase();
  return library.voices.value.filter(voice => !needle || [voice.name, voice.tone, voice.lang, voice.gender, voice.age, voice.group, voice.origin, voice.source, voice.license, voice.originalFile].join(" ").toLowerCase().includes(needle));
});
function facetPool(except?: FacetKey) { return searched.value.filter(voice => facetDefinitions.every(facet => facet.key === except || !filters[facet.key] || voice[facet.key] === filters[facet.key])); }
function facetOptions(key: FacetKey) {
  const counts = new Map<string, number>();
  for (const voice of facetPool(key)) counts.set(voice[key], (counts.get(voice[key]) ?? 0) + 1);
  return [...counts].map(([value, count]) => ({ value, count }));
}
const filtered = computed(() => {
  const items = facetPool();
  if (sort.value === "name") items.sort((a, b) => a.name.localeCompare(b.name, "zh-CN", { numeric: true }));
  else if (sort.value === "durationAsc") items.sort((a, b) => (a.duration ?? Infinity) - (b.duration ?? Infinity));
  else if (sort.value === "durationDesc") items.sort((a, b) => (b.duration ?? -Infinity) - (a.duration ?? -Infinity));
  return items;
});
const displayed = computed(() => filtered.value.slice(0, visibleLimit.value));
const selected = computed(() => library.voices.value.find(voice => voice.id === selectedId.value));
watch(visible, value => { if (value) void library.load(); else stop(); }, { immediate: true });
watch([query, sort, () => ({ ...filters })], () => { visibleLimit.value = 60; resultsElement.value?.scrollTo({ top: 0 }); });
watch(continuous, value => { if (value) loop.value = false; });
watch(loop, value => { if (value) continuous.value = false; });
onScopeDispose(stop);
function formatTime(seconds: number | null) { if (seconds === null) return "未知时长"; const value = Math.round(seconds); return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`; }
function clearFilters() { query.value = ""; for (const facet of facetDefinitions) filters[facet.key] = ""; }
function loadMore(event: Event) { const element = event.currentTarget as HTMLElement; if (element.scrollHeight - element.scrollTop - element.clientHeight < 240) visibleLimit.value = Math.min(filtered.value.length, visibleLimit.value + 60); }
function stop() { audioElement.value?.pause(); playing.value = false; }
function useSelected() {
  const voice = selected.value;
  if (!voice || props.selecting || props.canSelect && !props.canSelect(voice)) return;
  stop();
  emit("select", voice);
}
function selectVoice(voice: LibraryVoice, event: Event) {
  if (selectedId.value !== voice.id) { stop(); selectedId.value = voice.id; }
  (event.currentTarget as HTMLElement).focus({ preventScroll: true });
}
function copyShortcut(event: KeyboardEvent) {
  if (!visible.value || !selected.value || !(event.ctrlKey || event.metaKey) || event.code !== "KeyC" || event.shiftKey || event.altKey || event.isComposing
    || (event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable]:not([contenteditable='false']), [role='textbox']")) || window.getSelection()?.toString()) return;
  event.preventDefault();
  event.stopPropagation();
  if (!event.repeat) void copySelectedAudio();
}
async function copySelectedAudio() {
  const voice = selected.value;
  if (!voice || copying.value) return;
  copying.value = true;
  try { await copyAudioAsset(`voiceLibrary/${voice.file}`, `${voice.name}.${voice.format}`); ElMessage.success("已复制音频文件，选中画布音频节点后按 Ctrl+V 导入"); }
  catch (cause) { ElMessage.error((cause as { response?: { data?: { message?: string } } })?.response?.data?.message || (cause instanceof Error ? cause.message : "复制音频失败")); }
  finally { copying.value = false; }
}
async function playVoice(voice: LibraryVoice, restart = false) {
  if (!visible.value) return;
  if (!restart && selectedId.value === voice.id && playing.value) { stop(); return; }
  if (selectedId.value !== voice.id) { stop(); selectedId.value = voice.id; await nextTick(); }
  const audio = audioElement.value;
  if (!audio || !visible.value || selectedId.value !== voice.id) return;
  if (restart) audio.currentTime = 0;
  try { await audio.play(); }
  catch { if (visible.value && selectedId.value === voice.id) ElMessage.error("无法播放这条音色，请检查音频文件或重新点击试听"); }
}
function step(direction: number) {
  const items = filtered.value;
  if (!items.length) return;
  const index = items.findIndex(voice => voice.id === selectedId.value);
  void playVoice(items[index < 0 ? 0 : (index + direction + items.length) % items.length]!, true);
}
function ended() { playing.value = false; if (continuous.value && visible.value) step(1); }
function audioError() { if (visible.value && selected.value && audioElement.value?.currentSrc) ElMessage.error("音频文件无法读取，请检查素材文件是否仍在音色库中"); }
async function copy(value: string, message: string) { try { await navigator.clipboard.writeText(value); ElMessage.success(message); } catch { ElMessage.error("复制失败，请手动选择并复制"); } }
</script>

<style scoped lang="scss">
.voiceLibrary {
  display: flex; flex-direction: column; height: 100%; min-height: 0; color: var(--el-text-color-primary);
  .libraryHeader { display: flex; flex-shrink: 0; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 16px; border-bottom: 1px solid var(--el-border-color-lighter);
    .libraryHeading, .headerActions { display: flex; align-items: center; gap: 12px; }
    h2 { display: flex; align-items: center; gap: 8px; margin: 0; font-size: 18px; } .resultCount, .selectionHint, a { font-size: 12px; color: var(--el-text-color-secondary); } a { text-decoration: none; }
  }
  .libraryToolbar { display: flex; flex-shrink: 0; gap: 12px; padding: 10px 16px; border-bottom: 1px solid var(--el-border-color-lighter); .el-select { width: 180px; flex-shrink: 0; } }
  .libraryBody { display: flex; flex: 1; min-height: 0;
    .filterSidebar { width: 180px; flex-shrink: 0; padding: 10px; overflow-y: auto; border-right: 1px solid var(--el-border-color-lighter);
      .clearFilters { width: 100%; } .facetSection { margin: 6px 0 14px; h3 { margin: 8px; font-size: 12px; color: var(--el-text-color-secondary); } button { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; padding: 7px 9px; border: 0; border-radius: 6px; background: transparent; color: inherit; text-align: left; cursor: pointer; font: inherit; font-size: 12px; span { color: var(--el-text-color-secondary); } &:hover { background: var(--el-fill-color); } &.active { background: var(--el-color-primary-light-9); color: var(--el-color-primary); } } }
    }
    .voiceResults { flex: 1; min-width: 0; overflow-y: auto; padding: 16px; .loadMore { display: flex; margin: 16px auto 0; } }
    .voiceGrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); align-items: start; gap: 12px;
      .voiceCard { min-width: 0; padding: 14px; border: 1px solid var(--el-border-color); border-radius: 12px; background: var(--el-bg-color); cursor: pointer; &:hover, &.selected { border-color: var(--el-color-primary); } &.selected { box-shadow: inset 0 0 0 1px var(--el-color-primary); } &:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 2px; } &.playing { background: var(--el-color-primary-light-9); }
        .cardHeading { display: flex; align-items: center; gap: 9px; h3 { flex: 1; min-width: 0; margin: 0; font-size: 14px; overflow-wrap: anywhere; } .playVoice { flex-shrink: 0; } .duration { flex-shrink: 0; font-size: 12px; color: var(--el-text-color-secondary); } }
        .voiceTags { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 12px; } .voiceOrigin { margin: 9px 0; font-size: 12px; color: var(--el-text-color-secondary); } .voiceTone { margin: 8px 0; font-size: 11px; font-family: monospace; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--el-text-color-secondary); }
        .cardActions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; .el-button { padding: 4px 0; margin: 0; } a { color: var(--el-color-primary); font-size: 12px; text-decoration: none; } }
        .sourceDetails { margin-top: 8px; font-size: 11px; color: var(--el-text-color-secondary); summary { cursor: pointer; } p { margin: 7px 0 0; overflow-wrap: anywhere; line-height: 1.6; } }
      }
    }
  }
  .voicePlayer { display: flex; flex-shrink: 0; align-items: center; gap: 12px; padding: 10px 16px; border-top: 1px solid var(--el-border-color); background: var(--el-bg-color-overlay);
    .playerIdentity { display: flex; flex-direction: column; flex: 0 1 260px; gap: 4px; min-width: 0; strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; } span { font-size: 11px; color: var(--el-text-color-secondary); } }
    .playerSteps { display: flex; flex-shrink: 0; gap: 2px; .el-button { margin: 0; } } audio { height: 34px; flex: 1; min-width: 180px; } .playerOptions { display: flex; gap: 12px; .el-checkbox { margin: 0; } }
  }
}
@media (max-width: 850px) { .voiceLibrary { .libraryBody { .filterSidebar { width: 135px; } .voiceGrid { grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); } } .voicePlayer { flex-wrap: wrap; .playerIdentity { flex: 1; } audio { flex-basis: 100%; order: 1; } } } }
:global(.voiceLibraryDrawer.el-drawer) { top: 58px; right: 16px; bottom: 16px; height: auto; border: 1px solid var(--el-border-color); border-radius: 16px; box-shadow: var(--el-box-shadow-dark); }
:global(.voiceLibraryDrawer > .el-drawer__body) { padding: 0; overflow: hidden; }
</style>

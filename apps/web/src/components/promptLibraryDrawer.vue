<template>
  <workspaceLibraryPanel v-model="visible" class="promptLibraryDrawer" title="提示词库" :embedded="embedded">
    <div class="promptLibrary" @keydown.stop @wheel.stop>
      <header class="libraryHeader">
        <div class="libraryHeading"><h2><icon-books :size="18" />提示词库</h2><span class="resultCount">{{ filtered.length }} 条</span><small v-if="request" :title="request.label">用于：{{ request.label }}</small></div>
        <div class="headerActions">
          <el-button size="small" @click="editNew()">新增提示词</el-button>
          <el-button v-if="!embedded" text aria-label="关闭提示词库" @click="visible = false"><icon-x :size="20" /></el-button>
        </div>
      </header>
      <div class="libraryFilters">
        <el-input v-model="query" class="librarySearch" clearable placeholder="搜索名称、正文或标签" aria-label="搜索提示词" :prefixIcon="IconSearch" />
        <div class="filterRow">
          <el-segmented v-model="kind" :options="kindOptions" aria-label="提示词类型" />
          <el-button size="small" :type="favoritesOnly ? 'primary' : 'default'" @click="favoritesOnly = !favoritesOnly"><icon-star :size="14" />收藏</el-button>
          <el-select v-model="category" class="sourceFilter" clearable placeholder="全部来源" aria-label="提示词来源"><el-option v-for="value in categories" :key="value" :label="value" :value="value" /></el-select>
        </div>
      </div>
      <el-alert v-if="library.error.value || library.state.value.error" :title="library.error.value || library.state.value.error" type="error" :closable="false" showIcon><el-button v-if="library.error.value" text @click="library.load">重试</el-button></el-alert>
      <div v-loading="library.loading.value" class="libraryBody">
        <aside class="librarySidebar" aria-label="提示词标签筛选">
          <div class="sidebarHeading"><strong>标签 <small>{{ tags.length }}</small></strong><el-button text size="small" :disabled="!selectedTags.length" @click="selectedTags = []">清除</el-button></div>
          <el-input v-model="tagQuery" class="tagSearch" size="small" clearable placeholder="查找标签" aria-label="查找提示词标签" />
          <button class="allTags" type="button" :class="{ active: !selectedTags.length }" :aria-pressed="!selectedTags.length" @click="selectedTags = []; tagQuery = ''">全部标签</button>
          <div class="tagOptions"><el-check-tag v-for="tag in matchingTags" :key="tag" :checked="selectedTags.includes(tag)" @change="toggleTag(tag)">{{ tag }}</el-check-tag></div>
          <p v-if="!matchingTags.length" class="noTags">{{ tagQuery ? '未找到匹配标签' : '当前分类暂无标签' }}</p>
        </aside>
        <section ref="resultsElement" class="libraryResults" aria-label="提示词列表" @scroll="loadMore">
          <div class="promptGrid">
            <article v-for="item in displayed" :key="item.id" class="promptCard" :class="{ selected: selectedId === item.id }" @mouseenter="startPreview(item)" @mouseleave="stopPreview" @focusin="startPreview(item)" @focusout="leaveCard">
              <button class="cardPreview" type="button" :aria-label="'预览提示词：' + item.title" @click="openDetails(item)">
                <div class="cardMedia">
                  <img v-if="item.coverUrl && !brokenCovers.has(item.id)" :src="item.coverUrl" :alt="item.title" loading="lazy" @error="brokenCovers.add(item.id)" />
                  <div v-else class="textCover"><icon-file-text :size="28" /><span>{{ kindLabel(item.kind) }}</span></div>
                  <video v-if="item.videoUrl && previewId === item.id" :ref="value => setPreviewVideo(item.id, value)" :data-preview-id="item.id" :src="item.videoUrl" :poster="item.coverUrl" muted playsinline preload="metadata" aria-hidden="true" @playing="markPlaying(item.id)" />
                </div>
                <span v-if="item.videoUrl" class="videoBadge"><icon-player-play :size="13" />{{ previewId === item.id && previewPlaying ? '正在播放' : '悬停播放' }}</span>
                <div class="cardText"><strong>{{ item.title }}</strong><p v-if="!item.coverUrl || brokenCovers.has(item.id)">{{ item.description || item.prompt }}</p><small>{{ item.category }}</small></div>
              </button>
              <button class="favoriteButton" type="button" :aria-label="(isFavorite(item.id) ? '取消收藏：' : '收藏：') + item.title" :aria-pressed="isFavorite(item.id)" @click="favorite(item.id)"><component :is="isFavorite(item.id) ? IconStarFilled : IconStar" :size="17" /></button>
            </article>
          </div>
          <el-button v-if="displayed.length < filtered.length" class="loadMoreButton" @click="visibleLimit += 60">加载更多 · 还有 {{ filtered.length - displayed.length }} 条</el-button>
          <el-empty v-if="!filtered.length && !library.loading.value" description="没有符合条件的提示词" :imageSize="70" />
        </section>
      </div>
      <footer v-if="request?.text" class="libraryFooter"><span>目标：{{ request.label }}</span><el-button text size="small" @click="editNew(undefined, true)">保存当前提示词为模板</el-button></footer>
    </div>
  </workspaceLibraryPanel>
  <el-dialog v-model="detailVisible" class="promptLibraryDetailDialog" :title="draft ? '编辑我的提示词' : selected?.title || '提示词详情'" width="min(880px, calc(100vw - 32px))" alignCenter appendToBody :closeOnClickModal="!saving && !applying" :closeOnPressEscape="!saving && !applying">
    <section class="libraryDetail" aria-label="提示词详情" @keydown.stop>
      <template v-if="draft">
        <label>名称<el-input v-model="draft.title" :disabled="saving" :maxlength="draft.kind === 'text' ? 80 : 300" aria-label="模板名称" /></label>
        <label>用途<el-select v-model="draft.kind" :disabled="saving || !!draft.legacyId" aria-label="模板用途"><el-option v-for="option in kindOptions.slice(1)" :key="option.value" :value="option.value" :label="option.label" /></el-select></label>
        <label v-if="draft.kind !== 'text'">标签<el-select v-model="draft.tags" :disabled="saving" multiple filterable allowCreate defaultFirstOption aria-label="模板标签"><el-option v-for="tag in tags" :key="tag" :value="tag" :label="tag" /></el-select></label>
        <label>提示词<el-input v-model="draft.prompt" :disabled="saving" type="textarea" :rows="14" :maxlength="draft.kind === 'text' ? 20000 : 50000" aria-label="模板正文" /></label>
      </template>
      <template v-else-if="selected">
        <div class="detailTags"><el-tag size="small">{{ kindLabel(selected.kind) }}</el-tag><el-tag v-if="selected.model" size="small" type="info">{{ selected.model }}</el-tag><el-tag v-if="selected.duration" size="small" type="info">{{ selected.duration }}</el-tag><el-button text :aria-label="isFavorite(selected.id) ? '取消收藏当前提示词' : '收藏当前提示词'" @click="favorite(selected.id)"><component :is="isFavorite(selected.id) ? IconStarFilled : IconStar" :size="18" /></el-button></div>
        <p v-if="selected.sourceUrl || selected.author" class="sourceAttribution"><a v-if="selected.sourceUrl" :href="selected.sourceUrl" target="_blank" rel="noopener noreferrer">{{ selected.category }} · 查看原来源</a><span v-if="selected.author">{{ selected.sourceUrl ? ' · ' : '' }}{{ selected.author }}</span></p>
        <video v-if="selected.videoUrl" :key="selected.videoUrl" :src="detailVisible ? selected.videoUrl : undefined" :poster="selected.coverUrl" controls preload="metadata" playsinline />
        <el-image v-else-if="selected.coverUrl" :src="selected.coverUrl" :previewSrcList="[selected.coverUrl]" fit="contain" previewTeleported />
        <div v-if="selected.referenceImageUrls?.length" class="referenceImages"><el-image v-for="url in selected.referenceImageUrls" :key="url" :src="url" :previewSrcList="selected.referenceImageUrls" fit="cover" previewTeleported /></div>
        <p v-if="selected.description" class="description">{{ selected.description }}</p>
        <pre class="promptBody">{{ selected.prompt }}</pre>
        <p v-if="request" class="usageNote">只填入文字；参考图和模型参数不会自动应用。</p>
      </template>
    </section>
    <template #footer>
      <div class="detailActions">
        <template v-if="draft"><el-button :disabled="saving" @click="detailVisible = false">取消</el-button><el-button type="primary" :loading="saving" :disabled="!draft.title.trim() || !draft.prompt.trim()" @click="saveDraft">保存提示词</el-button></template>
        <template v-else-if="selected">
          <template v-if="request"><el-button type="primary" :disabled="applying || !request.available()" :loading="applying" @click="apply('insert')">插入到光标处</el-button><el-button :disabled="applying || !request.available()" @click="apply('replace')">替换全文</el-button></template>
          <el-button @click="copy(selected.prompt)">复制提示词</el-button><el-button @click="editNew(selected)">{{ selected.readOnly ? '另存为我的提示词' : '编辑' }}</el-button>
          <el-button v-if="!selected.readOnly" type="danger" plain :disabled="saving" @click="removeSelected">删除</el-button>
        </template>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, nextTick, onScopeDispose, ref, toRaw, watch } from "vue";
import { ElAlert, ElButton, ElCheckTag, ElDialog, ElEmpty, ElImage, ElInput, ElMessage, ElMessageBox, ElOption, ElSegmented, ElSelect, ElTag, vLoading } from "element-plus";
import "element-plus/es/components/alert/style/css";
import "element-plus/es/components/check-tag/style/css";
import "element-plus/es/components/dialog/style/css";
import "element-plus/es/components/empty/style/css";
import "element-plus/es/components/image/style/css";
import "element-plus/es/components/input/style/css";
import "element-plus/es/components/loading/style/css";
import "element-plus/es/components/segmented/style/css";
import "element-plus/es/components/select/style/css";
import { IconBooks, IconFileText, IconPlayerPlay, IconSearch, IconStar, IconStarFilled, IconX } from "@tabler/icons-vue";
import type { PromptLibraryRequest } from "@toonflow/node-shared/promptLibrary";
import { usePromptLibraryStore, type LibraryPrompt } from "@/stores/promptLibrary";
import workspaceLibraryPanel from "./workspaceLibraryPanel.vue";
const props = defineProps<{ request?: PromptLibraryRequest; embedded?: boolean }>();
const visible = defineModel<boolean>({ required: true });
const library = usePromptLibraryStore();
const query = ref(""), kind = ref("all"), category = ref(""), favoritesOnly = ref(false);
const tagQuery = ref(""), visibleLimit = ref(60), resultsElement = ref<HTMLElement>();
const brokenCovers = ref(new Set<string>());
const selectedTags = ref<string[]>([]), selectedId = ref("");
const draft = ref<LibraryPrompt>(), saving = ref(false), applying = ref(false);
const detailVisible = ref(false), previewId = ref(""), previewPlaying = ref(false);
const previewVideo = ref<HTMLVideoElement>();
const kindOptions = [{ label: "全部", value: "all" }, { label: "文本", value: "text" }, { label: "图片", value: "image" }, { label: "视频", value: "video" }, { label: "音频", value: "audio" }];
const kindLabel = (value: string) => kindOptions.find(item => item.value === value)?.label ?? value;
const baseItems = computed(() => library.state.value.items.filter(item => (kind.value === "all" || item.kind === kind.value) && (!category.value || item.category === category.value)));
const categories = computed(() => [...new Set(library.state.value.items.filter(item => kind.value === "all" || item.kind === kind.value).map(item => item.category))]);
const tags = computed(() => [...new Set(baseItems.value.flatMap(item => item.tags))]);
const matchingTags = computed(() => tags.value.filter(tag => tag.toLowerCase().includes(tagQuery.value.trim().toLowerCase())));
const filtered = computed(() => {
  const needle = query.value.trim().toLowerCase();
  return baseItems.value.filter(item => (!favoritesOnly.value || isFavorite(item.id)) && selectedTags.value.every(tag => item.tags.includes(tag))
    && (!needle || [item.title, item.prompt, item.description, ...item.tags].join("\n").toLowerCase().includes(needle)));
});
const selected = computed(() => library.state.value.items.find(item => item.id === selectedId.value));
const displayed = computed(() => filtered.value.slice(0, visibleLimit.value));
const isFavorite = (id: string) => library.state.value.favorites.includes(id);
watch(kind, () => { category.value = ""; selectedTags.value = []; });
watch(() => props.request, request => { if (request) { kind.value = request.kind; selectedId.value = ""; draft.value = undefined; } }, { immediate: true });
watch(visible, value => { if (value) void library.load(); else { stopPreview(); detailVisible.value = false; } }, { immediate: true });
watch(displayed, items => { if (previewId.value && !items.some(item => item.id === previewId.value)) stopPreview(); });
watch([query, kind, category, favoritesOnly, selectedTags], () => { visibleLimit.value = 60; resultsElement.value?.scrollTo({ top: 0 }); });
onScopeDispose(stopPreview);
function setPreviewVideo(id: string, value: unknown) {
  if (value instanceof HTMLVideoElement && previewId.value === id) previewVideo.value = value;
  else if (!value && previewVideo.value?.dataset.previewId === id) previewVideo.value = undefined;
}
function markPlaying(id: string) { if (previewId.value === id) previewPlaying.value = true; }
async function startPreview(item: LibraryPrompt) {
  if (!item.videoUrl || !visible.value || detailVisible.value || previewId.value === item.id) return;
  stopPreview();
  previewId.value = item.id;
  await nextTick();
  const video = previewVideo.value;
  if (!video || previewId.value !== item.id) return;
  video.muted = true;
  if (video.readyState >= 1) video.currentTime = 0;
  // 每次悬停创建新的播放器，默认从零开始；离开时暂停并卸载，避免多卡同时播放。
  await video.play().catch(() => {});
}
function stopPreview() {
  const video = previewVideo.value;
  previewId.value = "";
  previewPlaying.value = false;
  previewVideo.value = undefined;
  if (video) { video.pause(); if (video.readyState >= 1) video.currentTime = 0; }
}
function leaveCard(event: FocusEvent) { if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) stopPreview(); }
function openDetails(item: LibraryPrompt) { stopPreview(); selectedId.value = item.id; draft.value = undefined; detailVisible.value = true; }
function toggleTag(tag: string) { selectedTags.value = selectedTags.value.includes(tag) ? selectedTags.value.filter(item => item !== tag) : [...selectedTags.value, tag]; }
function loadMore(event: Event) {
  const element = event.currentTarget as HTMLElement;
  if (element.scrollHeight - element.scrollTop - element.clientHeight < 240 && visibleLimit.value < filtered.value.length) visibleLimit.value += 60;
}
async function favorite(id: string) { try { await library.toggleFavorite(id); } catch (cause) { showError(cause); } }
async function copy(text: string) { try { await navigator.clipboard.writeText(text); ElMessage.success("已复制提示词"); } catch { ElMessage.error("复制失败，请手动选择正文复制"); } }
function editNew(item?: LibraryPrompt, current = false) {
  stopPreview();
  detailVisible.value = true;
  const source = item ? structuredClone(toRaw(item)) : undefined;
  draft.value = source && !source.readOnly ? source : { ...source, id: crypto.randomUUID(), title: source?.title ? `${source.title}（副本）` : "", prompt: current ? props.request?.text ?? "" : source?.prompt ?? "", kind: source?.kind ?? props.request?.kind ?? "text", category: "我的提示词", tags: source?.tags ?? [], readOnly: false };
}
async function saveDraft() {
  if (!draft.value || saving.value) return;
  saving.value = true;
  try { selectedId.value = await library.save(structuredClone(toRaw(draft.value))); draft.value = undefined; ElMessage.success("已保存提示词"); }
  catch (cause) { showError(cause); }
  finally { saving.value = false; }
}
async function apply(mode: "insert" | "replace") {
  const request = props.request, item = selected.value;
  if (!request || !item || applying.value) return;
  if (!request.available()) return ElMessage.warning("原编辑框已关闭，请从目标节点重新打开提示词库");
  applying.value = true;
  try {
    if (mode === "replace" && request.text.trim()) {
      const confirmed = await ElMessageBox.confirm("将替换目标编辑框的全部提示词，参考素材保持不变。", "替换提示词", { type: "warning", confirmButtonText: "替换全文", cancelButtonText: "取消" }).then(() => true, () => false);
      if (!confirmed) return;
    }
    if (!request.available()) throw new Error("目标编辑框已变化，请重新打开");
    await request.apply(item.prompt, mode);
    visible.value = false;
    ElMessage.success(mode === "insert" ? "已插入提示词" : "已替换提示词");
  } catch (cause) { showError(cause); }
  finally { applying.value = false; }
}
async function removeSelected() {
  const item = selected.value;
  if (!item || item.readOnly || saving.value) return;
  const confirmed = await ElMessageBox.confirm(`删除“${item.title}”？使用过它的节点和提示词不会改变。`, "删除我的提示词", { type: "warning", confirmButtonText: "删除", cancelButtonText: "取消" }).then(() => true, () => false);
  if (!confirmed) return;
  saving.value = true;
  try { await library.remove(item); selectedId.value = ""; detailVisible.value = false; ElMessage.success("已删除提示词"); }
  catch (cause) { showError(cause); }
  finally { saving.value = false; }
}
function showError(cause: unknown) { ElMessage.error(cause instanceof Error ? cause.message : "操作失败"); }
</script>

<style scoped lang="scss">
.promptLibrary {
  display: flex; flex-direction: column; height: 100%; min-height: 0; color: var(--el-text-color-primary); container-type: inline-size;
  .libraryHeader { display: flex; flex: 0 0 auto; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 14px; border-bottom: 1px solid var(--el-border-color-lighter);
    .libraryHeading { display: flex; align-items: center; gap: 10px; min-width: 0; } h2 { display: flex; align-items: center; flex-shrink: 0; gap: 7px; margin: 0; font-size: 16px; }
    .resultCount { flex-shrink: 0; color: var(--el-text-color-placeholder); font-size: 12px; } small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--el-text-color-secondary); }
    .headerActions { display: flex; flex-shrink: 0; align-items: center; gap: 4px; .el-button + .el-button { margin-left: 0; } .el-button.is-text { padding: 6px; } }
  }
  .libraryFilters { flex: 0 0 auto; padding: 10px 14px; border-bottom: 1px solid var(--el-border-color-lighter);
    .filterRow { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 8px; .el-button + .el-button { margin-left: 0; } } .sourceFilter { width: 150px; }
  }
  @container (min-width: 1000px) { .libraryFilters { display: flex; align-items: center; gap: 12px; .librarySearch { flex: 1; min-width: 200px; } .filterRow { flex-shrink: 0; flex-wrap: nowrap; margin-top: 0; } } }
  .libraryBody { display: grid; grid-template-columns: 180px minmax(0, 1fr); flex: 1; min-height: 0; }
  .librarySidebar { overflow-y: auto; min-width: 0; padding: 10px; border-right: 1px solid var(--el-border-color-lighter);
    .sidebarHeading { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; font-size: 12px; small { font-weight: normal; color: var(--el-text-color-placeholder); } }
    .tagSearch { margin-bottom: 10px; }
    .allTags { width: 100%; padding: 7px 10px; margin-bottom: 10px; border: 1px solid var(--el-border-color-light); border-radius: 6px; color: var(--el-text-color-regular); background: none; text-align: left; cursor: pointer; &.active { color: var(--el-color-primary); background: var(--el-color-primary-light-9); border-color: var(--el-color-primary-light-5); } }
    .tagOptions { display: flex; flex-wrap: wrap; gap: 7px; .el-check-tag { max-width: 100%; padding: 5px 7px; white-space: normal; overflow-wrap: anywhere; font-size: 11px; line-height: 1.4; } }
    .noTags { color: var(--el-text-color-placeholder); font-size: 12px; }
  }
  .libraryResults { overflow-y: auto; padding: 12px; min-width: 0; .loadMoreButton { display: block; width: 100%; margin: 16px 0 4px; } }
  .promptGrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 12px; }
  .promptCard { position: relative; min-width: 0; border: 1px solid var(--el-border-color-light); border-radius: 12px; overflow: hidden; background: var(--el-bg-color); transition: border-color .15s;
    &:hover, &.selected { border-color: var(--el-color-primary); } &.selected { box-shadow: 0 0 0 1px var(--el-color-primary); }
    .cardPreview { position: relative; display: flex; flex-direction: column; width: 100%; height: 100%; padding: 0; border: 0; color: inherit; background: none; text-align: left; cursor: pointer;
      .cardMedia { position: relative; width: 100%; aspect-ratio: 4 / 3; overflow: hidden; background: var(--el-fill-color-light);
        > img, > video, .textCover { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; } > video { object-fit: contain; background: #090909; }
        .textCover { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; color: var(--el-text-color-placeholder); font-size: 12px; }
      }
      .cardText { padding: 8px 10px; strong { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; line-height: 1.5; font-size: 12px; } p { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; line-height: 1.5; color: var(--el-text-color-secondary); font-size: 11px; margin: 6px 0; } small { display: block; margin-top: 5px; color: var(--el-text-color-placeholder); font-size: 10px; } }
      .videoBadge { position: absolute; top: 8px; left: 8px; display: flex; align-items: center; gap: 3px; padding: 3px 5px; border-radius: 5px; color: white; background: #0009; font-size: 10px; pointer-events: none; }
    }
    .favoriteButton { position: absolute; top: 7px; right: 7px; display: grid; place-items: center; padding: 5px; border: none; border-radius: 50%; color: #fff; background: #0009; cursor: pointer; &[aria-pressed=true] { color: #ffd267; } }
  }
  .libraryFooter { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 4px 14px; border-top: 1px solid var(--el-border-color-lighter); font-size: 11px; color: var(--el-text-color-secondary); span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } }
  @media (max-width: 650px) { .libraryBody { grid-template-columns: 112px minmax(0, 1fr); } .librarySidebar { padding: 8px; .tagOptions { gap: 5px; } } .promptGrid { grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; } .libraryResults { padding: 8px; } .libraryHeading small, .libraryFooter span { display: none; } }
}
.libraryDetail {
  max-height: 65vh; overflow-y: auto; color: var(--el-text-color-primary);
  .detailTags { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
  > video, > .el-image { display: block; width: 100%; max-height: 300px; border-radius: 10px; background: var(--el-fill-color-light); }
  .referenceImages { display: flex; gap: 8px; margin-top: 8px; .el-image { width: 54px; height: 54px; border-radius: 6px; } }
  .description, .usageNote { color: var(--el-text-color-secondary); font-size: 12px; line-height: 1.7; }
  .sourceAttribution { font-size: 12px; color: var(--el-text-color-secondary); a { color: var(--el-color-primary); } }
  .promptBody { white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; font-size: 13px; line-height: 1.8; padding: 12px; background: var(--el-fill-color-light); border-radius: 10px; }
  > label { display: flex; flex-direction: column; gap: 6px; margin: 12px 0; font-size: 12px; }
}
.detailActions { display: flex; justify-content: flex-end; gap: 8px; flex-wrap: wrap; .el-button + .el-button { margin-left: 0; } }
:global(.promptLibraryDrawer.el-drawer.rtl) { top: 58px; right: 16px; bottom: 16px; height: auto; border: 1px solid var(--el-border-color); border-radius: 16px; box-shadow: var(--el-box-shadow-dark); }
:global(.promptLibraryDrawer > .el-drawer__body) { min-height: 0; padding: 0; overflow: hidden; }
</style>

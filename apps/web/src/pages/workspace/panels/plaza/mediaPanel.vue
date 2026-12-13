<template>
  <section class="browser" :class="{ wide: expanded, choosing: picker }" @click="menu = ''" @keydown.esc="closePicker">
    <header>
      <template v-if="(!searchOpen && !query) || expanded">
        <div class="tabs" @wheel.prevent="scrollSources">
          <button v-for="tab in tabs" :key="tab" :disabled="busy || editing" :aria-pressed="source === tab" @click="change(tab)">{{ !expanded && tab === mine ? '我的' : tab }}</button>
        </div>
        <div class="actions">
          <button v-if="!expanded && !editing && source !== mine" :aria-label="createLabel" :title="createLabel" @click="edit()"><icon-plus :size="15" /></button>
          <button v-if="!expanded && !editing" aria-label="搜索" @click="searchOpen = true"><icon-search :size="15" /></button>
          <button v-if="!picker" :aria-label="expanded ? '收起素材广场' : '展开素材广场'" @click="resize"><icon-minimize v-if="expanded" :size="16" /><template v-else><icon-maximize :size="14" />展开</template></button>
          <button v-if="expanded" :aria-label="picker ? '关闭影视指导' : '关闭素材广场'" :disabled="busy" @click="emit('close')"><icon-x :size="16" /></button>
        </div>
      </template>
      <template v-else>
        <input v-model="query" type="search" :aria-label="'搜索' + kind" :placeholder="'搜索' + kind" />
        <button @click="clearSearch">取消</button>
      </template>
    </header>
    <entryEditor v-if="editing" :kind="kind" :original="original" :failure="error" :busy="busy" @save="saveEntry" @cancel="stopEdit" />
    <template v-else-if="detail">
      <section v-if="kind === '角色'" class="roleDetail">
        <button class="dismiss" aria-label="返回角色列表" @click="detail = undefined"><icon-x :size="18" /></button>
        <div class="views"><mediaPreview v-for="(label, i) in roleViews" :key="i" :entry="detail" :index="i" :label="label" full /></div>
        <div class="voice"><button disabled title="暂未接入">选择角色音色 ›</button></div>
        <h3>{{ detail.title }}</h3><p>{{ detail.tags?.filter(Boolean).join(' · ') }}</p><p>{{ detail.description }}</p>
        <footer><button :disabled="!canInsert(detail)" @click="add(detail)">添加到画布</button><button class="primary" @click="edit(detail)">编辑角色</button></footer>
      </section>
      <section v-else class="detail">
        <div class="screen"><mediaPreview ref="detailPreview" :entry="detail" :illustrate="!!picker" full /></div>
        <aside>
          <header>
            <strong :title="detail.title">{{ detail.title }}</strong>
            <button v-if="detailPreview?.canCopyImage" class="copyImage" aria-label="复制图片" :disabled="copyingImage" @click="copyImage">
              <icon-check v-if="imageCopied" :size="15" /><icon-photo v-else :size="15" />
              <span aria-live="polite">{{ copyingImage ? "复制中…" : imageCopied === "file" ? "已复制文件" : imageCopied ? "已复制图片" : "复制图片" }}</span>
            </button>
            <button v-if="detailPreview?.canCopyImage" title="保存图片为 PNG" aria-label="保存图片为 PNG" @click="savePreview"><icon-download :size="16" /></button>
            <button aria-label="返回列表" @click="detail = undefined"><icon-x :size="18" /></button>
          </header>
          <p>{{ detail.source }} · {{ detail.author || (detail.files?.[0] ? '本地引用' : previewClip(detail) ? (detail.kind === '风格' ? '风格视频预览' : '影片剪辑') : previewSheet(detail) ? 'AI 生成预览图' : detail.colors ? '色板预览' : '预留位置') }}</p>
          <p v-if="detail.kind === '节奏' && previewClip(detail)">{{ clipCredit }}</p>
          <p v-if="detail.model">适配模型　{{ detail.model }}</p>
          <p v-if="detail.approximate">按实机画面近似配色，可编辑替换。</p>
          <div v-if="detail.colors" class="hex"><span v-for="(c, i) in detail.colors" :key="i"><i :style="{ backgroundColor: c }" />{{ c }}</span></div>
          <p>{{ picker ? describeChoice(detail).instruction : detail.description }}</p>
          <motionPrompt v-if="previewSheet(detail)" :key="detail.id" :entry="detail" />
          <footer>
            <button @click="star(detail)">{{ starred(detail) ? '取消收藏' : '收藏' }}</button>
            <button v-if="!detail.id.startsWith('director/')" @click="edit(detail)">{{ detail.files?.[0] || detail.colors ? '编辑' : '导入' }}{{ kind }}</button>
            <button v-if="picker" class="primary" :disabled="busy" :title="kind === '风格' ? '只应用风格描述，不添加预览图' : undefined" @click="confirmChoice(detail)">{{ kind === "风格" ? "应用风格" : "确定" }}</button>
            <button v-else class="primary" :disabled="!canInsert(detail)" @click="add(detail)">添加到画布</button>
          </footer>
        </aside>
      </section>
    </template>
    <template v-else>
      <div v-if="expanded" class="toolbar">
        <template v-if="kind === '角色' && !searchOpen">
          <select v-for="(options, i) in filters" :key="i" v-model="tags[i]" :aria-label="options[0]">
            <option value="">{{ options[0] }}</option><option v-for="value in options.slice(1)" :key="value">{{ value }}</option>
          </select>
        </template>
        <label v-else><icon-search :size="16" /><input v-model="query" type="search" :aria-label="'搜索' + kind" :placeholder="'搜索' + kind" /></label>
        <div class="actions">
          <button v-if="kind === '角色'" aria-label="切换角色搜索" @click="searchOpen ? clearSearch() : searchOpen = true"><icon-search :size="16" /></button>
          <button :aria-pressed="onlyStars" title="只看收藏" @click="onlyStars = !onlyStars"><icon-star :size="16" /></button>
          <button v-if="gallerySource" :title="gallery ? '切换宫格' : '切换画廊'" @click="switchView"><icon-layout-grid v-if="gallery" :size="16" /><icon-carousel-horizontal v-else :size="16" /></button>
          <button v-else-if="kind === '角色' || kind === '特效'" :title="dense ? '标准视图' : '紧凑视图'" @click="dense = !dense"><icon-adjustments-horizontal :size="16" /></button>
          <button v-if="source === '官方角色'" :disabled="busy" title="选择包含「序号 名称 · 全身图.png、头像、表情、转面板」的目录，只填空位" @click="browseRoles">批量导入</button>
          <button class="primary" @click="edit()"><icon-plus :size="15" />{{ createLabel }}</button>
        </div>
      </div>
      <template v-if="gallery && current">
        <div class="gallery" :class="{ cinema: kind === '风格' }">
          <div class="stage">
            <div v-for="offset in [-1, 1]" :key="offset" class="slide side" :class="offset < 0 ? 'prev' : 'next'" aria-hidden="true">
              <mediaPreview v-if="at(offset)" :key="at(offset)!.id" :entry="at(offset)!" :illustrate="!!picker" />
            </div>
            <div class="slide currentSlide" role="button" tabindex="0" :aria-label="'查看' + current.title + '详情'" title="双击查看详情"
              @dblclick.stop.prevent="view(current)" @keydown.enter.stop.prevent="view(current)" @keydown.space.stop.prevent="view(current)">
              <mediaPreview :key="current.id" :entry="current" :illustrate="!!picker" play />
            </div>
            <button aria-label="上一项" :disabled="!at(-1)" @click="cursor--"><icon-chevron-left :size="16" /></button>
            <button aria-label="下一项" :disabled="!at(1)" @click="cursor++"><icon-chevron-right :size="16" /></button>
          </div>
          <h3>{{ current.title }}<button :aria-pressed="starred(current)" title="收藏" @click="star(current)"><icon-star :size="17" /></button></h3>
          <small v-if="current.kind === '节奏' && previewClip(current)" class="credit">{{ clipCredit }}</small>
          <footer v-if="!picker">
            <button @click="view(current)">查看{{ kind }}</button>
            <button v-if="!current.files?.[0]" @click="edit(current)">导入预览</button>
            <button class="primary" :disabled="!canInsert(current)" @click="add(current)">添加到画布</button>
          </footer>
        </div>
      </template>
      <div v-else :key="source + query" class="cards" :class="{ dense, roles: kind === '角色', effects: kind === '特效', wideCards: landscape }" @scroll="menu = ''">
        <button v-if="source === mine && !query && !onlyStars" class="create" @click="edit()"><span><icon-plus :size="18" /></span>{{ createLabel }}</button>
        <article v-for="(entry, index) in filtered.slice(0, visibleCount)" :key="entry.id" :class="{ chosen: selected?.id === entry.id }">
          <button class="cover" :aria-label="entry.title" @click="pick(entry)" @dblclick="view(entry)">
            <mediaPreview :entry="entry" :illustrate="!!picker" />
            <span class="peek" @click.stop="view(entry)">查看{{ kind === '角色' ? '角色资产' : kind }}</span>
          </button>
          <button class="star" :aria-label="'收藏 ' + entry.title" :aria-pressed="starred(entry)" @click="star(entry)"><icon-star :size="15" /></button>
          <div class="title">
            <strong :title="entry.title">{{ entry.title }}</strong>
            <button :aria-label="'更多 ' + entry.title" @click.stop="menu = menu === entry.id ? '' : entry.id"><icon-dots :size="16" /></button>
          </div>
          <small v-if="entry.id.startsWith('director/')">导演色卡 · {{ entry.author }}</small>
          <small v-else-if="kind === '特效' || (kind === '风格' && !landscape)" :title="entry.model">{{ entry.author || entry.model || (entry.files?.[0] ? '本地引用' : '作者待补充') }}</small>
          <div v-if="menu === entry.id" class="menu" :class="{ above: index >= (expanded ? columns : 2) }">
            <button @click="view(entry)">查看{{ kind }}</button>
            <button v-if="!picker" :disabled="!canInsert(entry)" @click="add(entry)">添加到画布</button>
            <button v-if="!entry.id.startsWith('director/')" @click="edit(entry)">{{ entry.files?.[0] || entry.colors ? '编辑' : '导入' }}{{ kind }}</button>
            <button @click="star(entry)">{{ starred(entry) ? '取消收藏' : '收藏' }}</button>
          </div>
        </article>
        <button v-if="visibleCount < filtered.length" class="loadMore" @click="visibleCount += 30">加载更多（{{ visibleCount }} / {{ filtered.length }}）</button>
        <p v-if="!filtered.length && (source !== mine || query || onlyStars)" class="empty">{{ source === '最近使用' && !query ? '暂无使用记录' : '没有匹配的素材' }}</p>
      </div>
      <div v-if="picker" class="tray">
        <template v-if="candidate">
          <button class="thumb" :title="candidate.title" @click="view(candidate)"><mediaPreview :entry="candidate" illustrate /></button>
          <span :title="describeChoice(candidate).instruction">{{ describeChoice(candidate).instruction }}</span>
          <button v-if="gallery && !candidate.files?.[0]" @click="edit(candidate)">导入预览</button>
        </template>
        <button :disabled="busy" @click="emit('close')">取消</button>
        <button class="primary" :disabled="busy || !candidate" @click="candidate && confirmChoice(candidate)">{{ kind === "风格" ? "应用风格" : "确定" }}</button>
      </div>
      <div v-else-if="batch.length" class="tray">
        <span>将引用 {{ batch.length }} 组角色，共 {{ batch.length * roleViews.length }} 张图片。已有角色和不完整组已跳过。</span>
        <button :disabled="busy" @click="batch = []">取消</button>
        <button class="primary" :disabled="busy" @click="importRoles">确认导入</button>
      </div>
      <div v-else-if="selected" class="tray">
        <button class="thumb" :title="selected.title" @click="view(selected)"><mediaPreview :entry="selected" /></button>
        <button @click="selected = undefined">取消</button>
        <button v-if="!selected.files?.[0]" @click="edit(selected)">{{ selected.colors ? '编辑配色' : '导入' }}</button>
        <button class="primary" :disabled="!canInsert(selected)" @click="add(selected)">添加到画布</button>
      </div>
    </template>
    <workspacePicker ref="rolePicker" hideTrigger />
    <p v-if="error && !editing" class="error" role="alert">{{ error }}<button aria-label="关闭提示" @click="error = ''">×</button></p>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { ElMessage } from "element-plus";
import { IconPhoto, IconCheck, IconDownload } from "@tabler/icons-vue";
import { copyPreviewImage, imagePngBlob } from "@/lib/clipboard";
import { actualPlatform } from "@/lib/platform";
import saveFile from "@/lib/saveFile";
import { IconSearch, IconX, IconMaximize, IconMinimize, IconAdjustmentsHorizontal, IconStar, IconLayoutGrid, IconCarouselHorizontal, IconChevronLeft, IconChevronRight, IconPlus, IconDots } from "@tabler/icons-vue";
import { getMediaMimeType } from "@toonflow/node-shared/mediaTypes";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import workspacePicker from "@/pages/home/workspacePicker.vue";
import { settings, saveSettings } from "@/stores/settings";
import mediaPreview from "./mediaPreview.vue";
import motionPrompt from "./motionPrompt.vue";
import entryEditor from "./entryEditor.vue";
import { panelState, presets, filters, roleViews, type Kind, type Entry, type Library } from "./catalog";
import { describeChoice, directorChoices } from "./guidance";
import { previewClip, previewSheet } from "./previewMedia";
import type { PlazaSelection } from "@toonflow/node-shared/plazaSelection";

const clipCredit = "Tears of Steel · (CC) Blender Foundation | mango.blender.org · CC BY 3.0";

const props = defineProps<{ kind: Kind; expanded: boolean; insert?: (file: File, canvasId: string) => Promise<void>; canvasId?: string; picker?: { id?: string } }>();
const emit = defineEmits<{ close: []; resize: []; choose: [choice: PlazaSelection] }>();
const pickerTab = ref(props.kind === "风格" ? "影视风格" : "官方" + props.kind);
const source = computed(() => props.picker ? pickerTab.value : panelState.sources[props.kind]);
const mine = computed(() => "我的" + props.kind);
const tabs = computed(() => props.kind === "风格" ? [mine.value, "影视风格", ...(props.picker ? [] : ["Lib 风格"]), "最近使用"] :
  [mine.value, "官方" + props.kind, ...(props.kind === "特效" ? ["最近使用"] : [])]);
const createLabel = computed(() => props.kind === "角色" ? "创建新角色" : props.kind === "配色" ? "创建配色" : "导入" + props.kind);
const query = ref(""), tags = ref(["", "", ""]), onlyStars = ref(false), searchOpen = ref(false);
const menu = ref(""), error = ref(""), busy = ref(false), editing = ref(false), dense = ref(false);
const selected = ref<Entry>(), detail = ref<Entry>(), original = ref<Entry>();
const detailPreview = ref<InstanceType<typeof mediaPreview>>();
const copyingImage = ref(false);
const imageCopied = ref<"file" | "image">();
let copiedTimer: number | undefined;
watch(detail, () => { imageCopied.value = undefined; });
onBeforeUnmount(() => window.clearTimeout(copiedTimer));
const cursor = ref(0), gridView = ref(false), visibleCount = ref(30);
const gallerySource = computed(() => source.value === "影视风格" || props.kind === "节奏");
const gallery = computed(() => props.expanded && gallerySource.value && !gridView.value);
const landscape = computed(() => !!props.picker || gallerySource.value || props.kind === "构图" || props.kind === "配色");
const columns = computed(() => landscape.value ? 4 : props.kind === "角色" ? 5 : 6);

function readLibrary(current: Record<string, unknown>): Library {
  const library = (current.stores as { plazaMedia?: Library } | undefined)?.plazaMedia;
  return library ?? { entries: [], stars: [], recent: [] };
}
const library = computed(() => readLibrary(settings.value));
const starred = (item: Entry) => library.value.stars.includes(item.id);
const directors = ref<Entry[]>([]);
const mergedItems = computed(() => {
  const merged = new Map(presets.filter(item => item.kind === props.kind && (!props.picker || item.source !== "Lib 风格")).map(item => [item.id, item]));
  for (const entry of [...library.value.entries, ...directors.value]) {
    if (entry.kind === props.kind && (!props.picker || entry.source !== "Lib 风格")) merged.set(entry.id, entry);
  }
  return merged;
});
const filtered = computed(() => {
  const { recent } = library.value;
  const merged = mergedItems.value;
  const list = source.value === "最近使用" ? recent.map(id => merged.get(id)).filter((item): item is Entry => !!item)
    : Array.from(merged.values()).filter(item => item.source === source.value || (source.value === mine.value && starred(item)));
  const term = query.value.toLowerCase().trim();
  return list.filter(item => (!onlyStars.value || starred(item)) && tags.value.every((tag, i) => !tag || item.tags?.[i] === tag)
    && [item.title, item.description, item.model, item.author].join(" ").toLowerCase().includes(term));
});
const at = (offset: number) => filtered.value[cursor.value + offset];
const current = computed(() => at(0));
const candidate = computed(() => gallery.value ? current.value : filtered.value.find(entry => entry.id === selected.value?.id));
function switchView() {
  if (props.picker && gallery.value) selected.value = current.value;
  else if (props.picker && selected.value) cursor.value = Math.max(0, filtered.value.indexOf(selected.value));
  gridView.value = !gridView.value;
}
function restoreChoice() {
  const item = props.picker?.id && mergedItems.value.get(props.picker.id);
  if (!item) return;
  pickerTab.value = item.source;
  selected.value = item;
  cursor.value = Math.max(0, filtered.value.findIndex(entry => entry.id === item.id));
  visibleCount.value = Math.max(30, cursor.value + 1);
}
restoreChoice();
if (props.picker && props.kind === "风格") {
  const controller = new AbortController();
  onBeforeUnmount(() => controller.abort());
  directorChoices(controller.signal).then(entries => {
    directors.value = entries;
    if (props.picker?.id?.startsWith("director/") && !query.value && !selected.value && !cursor.value) restoreChoice();
  }).catch(() => { if (!controller.signal.aborted) error.value = "导演色卡暂时不可用"; });
}
async function confirmChoice(item: Entry) {
  if (busy.value) return;
  busy.value = true;
  try {
    if (item.kind === "风格" && library.value.recent[0] !== item.id) {
      await update(({ recent }) => ({ recent: [item.id, ...recent.filter(id => id !== item.id)].slice(0, 100) }));
    }
    if (!disposed) emit("choose", describeChoice(item));
  } catch { error.value = "无法保存最近使用，请重试"; }
  finally { busy.value = false; }
}
watch([query, tags, onlyStars, source], () => { selected.value = undefined; cursor.value = 0; menu.value = ""; visibleCount.value = 30; }, { deep: true, flush: "sync" });
watch(filtered, items => { if (cursor.value >= items.length) cursor.value = Math.max(0, items.length - 1); });
function resize() {
  batch.value = [];
  if (props.expanded) detail.value = undefined;
  if (!props.expanded && gallerySource.value && selected.value) {
    cursor.value = Math.max(0, filtered.value.findIndex(item => item.id === selected.value?.id));
    selected.value = undefined;
  }
  emit("resize");
}
function clearSearch() {
  query.value = "";
  searchOpen.value = false;
}
function scrollSources(event: WheelEvent) {
  (event.currentTarget as HTMLElement).scrollLeft += event.deltaY || event.deltaX;
}
function change(tab: string) {
  if (busy.value || editing.value) return;
  resetSource(tab);
}
function resetSource(tab: string) {
  batch.value = [];
  if (props.picker) pickerTab.value = tab;
  else panelState.sources[props.kind] = tab;
  detail.value = undefined;
  selected.value = undefined;
  onlyStars.value = false;
  tags.value = ["", "", ""];
  clearSearch();
}
function edit(item?: Entry) {
  batch.value = [];
  original.value = item;
  editing.value = true;
  error.value = "";
}
function stopEdit() {
  editing.value = false;
  original.value = undefined;
  error.value = "";
}
async function copyImage() {
  const preview = detailPreview.value;
  const entry = detail.value;
  if (!entry || !preview?.canCopyImage || copyingImage.value) return;
  const file = entry.files?.[0];
  copyingImage.value = true;
  imageCopied.value = undefined;
  try {
    let result: "file" | "image";
    if (file && actualPlatform.isLocalDesktop && actualPlatform.isWindows) {
      await useWorkspaceFiles(file.directory).copyToClipboard(file.path);
      result = "file";
    } else {
      result = await copyPreviewImage(preview.imageBlob());
    }
    if (detailPreview.value !== preview || detail.value !== entry) return;
    imageCopied.value = result;
    window.clearTimeout(copiedTimer);
    copiedTimer = window.setTimeout(() => { imageCopied.value = undefined; }, 2500);
  } catch {
    ElMessage.error("图片复制失败，可点击旁边的下载按钮保存 PNG");
  } finally {
    copyingImage.value = false;
  }
}
async function savePreview() {
  const preview = detailPreview.value;
  if (!preview?.canCopyImage || !detail.value) return;
  const name = detail.value.title.replace(/[\\/:*?"<>|]/g, "_");
  try {
    const png = await imagePngBlob(await preview.imageBlob());
    if (await saveFile(png, name + ".png")) ElMessage.success("图片已保存");
  } catch {
    ElMessage.error("保存预览图片失败，请重试");
  }
}
function view(item: Entry) {
  batch.value = [];
  detail.value = item;
  if (!props.expanded) emit("resize");
}
function pick(item: Entry) {
  if (props.kind === "角色") view(item);
  else selected.value = selected.value?.id === item.id ? undefined : item;
}
function back() {
  if (busy.value) return true;
  if (menu.value) menu.value = "";
  else if (batch.value.length) batch.value = [];
  else if (editing.value) stopEdit();
  else if (detail.value) detail.value = undefined;
  else if (selected.value) selected.value = undefined;
  else if (searchOpen.value || query.value) clearSearch();
  else return false;
  return true;
}
function closePicker(event: KeyboardEvent) {
  if (!props.picker) return;
  event.stopPropagation();
  if (!back()) emit("close");
}
defineExpose({ back, busy });

async function update(transform: (state: Library) => Partial<Library>) {
  await saveSettings(current => {
    const existing = readLibrary(current);
    return { stores: { ...(current.stores as object), plazaMedia: { ...existing, ...transform(existing) } } };
  });
}
const rolePicker = ref<InstanceType<typeof workspacePicker>>();
const batch = ref<Entry[]>([]);
async function browseRoles() {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  batch.value = [];
  try {
    const folder = await rolePicker.value?.chooseDirectory();
    if (!folder || disposed) return;
    const { directory, entries } = await useWorkspaceFiles(folder).list();
    const slots = presets.filter(item => item.source === "官方角色");
    const views = ["全身图", "头像", "表情", "转面板"];
    const groups = new Map<string, Entry | null>();
    for (const file of entries) {
      if (file.type !== "file") continue;
      const match = /^(\d{1,3}) (.+) · (全身图|头像|表情|转面板)\.png$/i.exec(file.name);
      if (!match) continue;
      const slot = slots[Number(match[1]) - 1], title = match[2]!, index = views.indexOf(match[3]!);
      if (!slot || (!slot.unnamed && slot.title !== title)) continue;
      if (!groups.has(slot.id)) groups.set(slot.id, { ...slot, title, unnamed: false, files: views.map(() => null) });
      const group = groups.get(slot.id);
      if (!group || group.title !== title || group.files![index]) groups.set(slot.id, null);
      else group.files![index] = { directory, path: file.path };
    }
    if (disposed) return;
    const taken = new Set(library.value.entries.map(item => item.id));
    batch.value = Array.from(groups.values()).filter((item): item is Entry => !!item?.files?.every(Boolean) && !taken.has(item.id));
    if (!batch.value.length) error.value = "没有可导入的空位。每组需使用相同的序号和名称，例如「02 圣诞树女孩 · 全身图.png」，并配齐头像、表情和转面板。";
  } catch { error.value = "角色目录读取失败，请检查访问权限"; }
  finally { busy.value = false; }
}
async function importRoles() {
  if (busy.value || !batch.value.length) return;
  busy.value = true;
  const incoming = batch.value;
  try {
    await update(({ entries }) => {
      const taken = new Set(entries.map(item => item.id));
      return { entries: [...entries, ...incoming.filter(item => !taken.has(item.id))] };
    });
    if (!disposed) resetSource("官方角色");
  } catch { error.value = "批量保存失败，请重试"; }
  finally { busy.value = false; }
}
async function star(item: Entry) {
  try {
    await update(({ stars }) => ({ stars: stars.includes(item.id) ? stars.filter(id => id !== item.id) : [...stars, item.id] }));
  } catch { error.value = "收藏保存失败，请重试"; }
}
async function saveEntry(entry: Entry) {
  if (busy.value) return;
  busy.value = true;
  try {
    await update(({ entries }) => ({ entries: [entry, ...entries.filter(item => item.id !== entry.id)] }));
    stopEdit();
    if (!disposed) {
      resetSource(entry.source);
      const index = filtered.value.findIndex(item => item.id === entry.id);
      if (index >= 0) {
        visibleCount.value = Math.max(visibleCount.value, index + 1);
        cursor.value = index;
        if (!gallery.value && props.kind !== "角色") selected.value = entry;
      }
    }
  } catch { error.value = "本地保存失败，请重试"; }
  finally { busy.value = false; }
}
const canInsert = (item: Entry) => !busy.value && !!props.canvasId && !!item.files?.[0];
let disposed = false;
onBeforeUnmount(() => { disposed = true; });
async function add(item: Entry) {
  const file = item.files?.[0];
  if (!file || !canInsert(item) || !props.canvasId || !props.insert) return;
  const target = props.canvasId;
  busy.value = true;
  error.value = "";
  try {
    const buffer = await useWorkspaceFiles(file.directory).read(file.path);
    if (disposed) return;
    const type = getMediaMimeType({ name: file.path, type: "" });
    await props.insert(new File([buffer], file.path.split("/").pop()!, { type }), target);
    try {
      await update(({ recent }) => ({ recent: [item.id, ...recent.filter(id => id !== item.id)].slice(0, 100) }));
    } catch { error.value = "已添加到画布，最近使用记录保存失败"; return; }
    emit("close");
  } catch { error.value = "无法添加，请检查本地原件是否存在及画布是否可用"; }
  finally { busy.value = false; }
}
</script>

<style scoped lang="scss" src="./mediaPanel.scss"></style>

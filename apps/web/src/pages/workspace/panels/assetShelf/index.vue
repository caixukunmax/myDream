<template>
  <component :is="embedded ? 'section' : 'dialog'" ref="panel" aria-label="资产库" class="shelf" :class="{ embedded, expanded, pinned: view.pinned && !expanded, inspecting: detail }"
    :style="{ '--width': view.width + 'px', '--columns': columns }" @keydown.stop="key" @cancel.prevent @click="menu = ''" @wheel.stop>
    <template v-if="!detail">
      <nav aria-label="资产库分类">
        <header><strong>资产库</strong><div v-if="!expanded" class="actions">
          <button :aria-pressed="view.pinned" :aria-label="view.pinned ? '取消固定' : '固定资产库'" @click="view.pinned = !view.pinned"><icon-layout-sidebar /></button>
          <button aria-label="关闭资产库" @click="close"><icon-x /></button>
        </div></header>
        <div class="tabs">
          <button v-for="tab in tabs" :key="tab.name" :aria-pressed="source === tab.name" :disabled="busy" @click="choose(tab.name)">
            <component v-if="expanded" :is="tab.icon" />{{ tab.name }}
          </button>
        </div>
      </nav>
      <div v-if="!expanded" class="resize" role="separator" aria-label="调整资产库宽度" tabindex="0" aria-orientation="vertical"
        :aria-valuenow="view.width" :aria-valuemin="320" :aria-valuemax="420" @pointerdown="startDrag" @pointermove="drag" @keydown.left.prevent="width(-10)" @keydown.right.prevent="width(10)" />
      <section class="body">
        <header v-if="expanded || !local" class="top">
          <strong v-if="local">本地资产</strong>
          <template v-else-if="saved">
            <template v-if="expanded">
              <button v-for="(name,i) in scopes" :key="name" :aria-pressed="scope === i" @click="setScope(i)">{{ name }}</button>
            </template>
            <button v-else @click.stop="toggle('scope')">{{ scopes[scope] }} <icon-chevron-down /></button>
          </template>
          <strong v-else-if="embedded">{{ source }} · 全部项目</strong>
          <template v-else>
            <button v-for="(s,i) in ['本项目','全部项目']" :key="s" :aria-pressed="view.all === !!i" @click="view.all = !!i">{{ s }}</button>
          </template>
          <div class="actions">
            <template v-if="!expanded">
              <button v-if="saved" aria-label="新建" :disabled="!!scope" @click.stop="toggle('create')"><icon-plus /></button>
              <button v-else aria-label="视图管理" @click.stop="toggle('view')"><icon-adjustments-horizontal /></button>
            </template>
            <button v-if="!embedded" :aria-label="expanded ? '收起资产库' : '展开资产库'" @click="resize(!expanded)">
              <icon-minimize v-if="expanded" /><template v-else><icon-maximize />展开</template>
            </button>
            <button v-if="expanded && !embedded" aria-label="关闭资产库" @click="close"><icon-x /></button>
          </div>
        </header>
        <div v-if="local || expanded || saved" class="tools">
          <div v-if="local && !searching" class="crumb">
            <button v-if="directoryRoot" aria-label="上一级" @click="up"><icon-chevron-left /></button>
            <button @click="home">全部</button><span v-if="directoryRoot">/ {{ leaf(folder || directoryRoot) }}</span>
          </div>
          <label v-if="searching" class="search"><icon-search /><input ref="searchInput" v-model="query" :placeholder="'搜索' + source" /><button aria-label="结束搜索" @click="stopSearch"><icon-x /></button></label>
          <div v-else-if="saved" class="chips">
            <button v-for="name in labels" :key="name" :aria-pressed="tag === name" @click="tag = name">{{ name }}</button>
            <button v-if="!scope" @click="startName('tag')"><icon-plus />新建标签</button>
          </div>
          <div v-else-if="!local" class="chips">
            <button v-for="name in types" :key="name" :aria-pressed="kind === name" @click="kind = name">{{ name }} <small>{{ count(name) }}</small></button>
          </div>
          <div class="actions">
            <button v-if="!searching && (local || saved && !scope)" aria-label="搜索资产" @click="search"><icon-search /></button>
            <button v-if="local" aria-label="连接本地文件夹" title="连接本地文件夹" :disabled="busy" @click="connect"><icon-folder-plus /></button>
            <button v-if="!saved" aria-label="视图管理" @click.stop="toggle('view')"><icon-adjustments-horizontal /></button>
            <button v-if="saved && expanded" class="primary" :disabled="!!scope || busy" @click.stop="toggle('create')"><icon-plus />新建</button>
            <button v-if="local && !expanded" aria-label="展开资产库" @click="resize(true)"><icon-maximize />展开</button>
          </div>
        </div>
        <div v-if="saved && folder && !scope" class="crumb path"><button @click="up"><icon-chevron-left />上一级</button><span>{{ folder }}</span></div>
        <div v-if="menu" class="popup" :class="{ scope: menu === 'scope', topMenu: !expanded && !local }" @click.stop>
          <template v-if="menu === 'view'">
            <label v-if="!expanded || local">视图 <select v-model="view.list" aria-label="视图"><option :value="false">宫格</option><option :value="true">列表</option></select></label>
            <template v-if="expanded && !isList"><small>视图密度</small><div class="range"><icon-layout-grid /><input v-model.number="view.density" type="range" min="1" max="5" aria-label="视图密度" /><icon-grid-dots /></div></template>
            <label v-if="!expanded || local">类型<select v-model="kind" aria-label="类型"><option v-for="name in types" :key="name">{{ name }}</option></select></label>
            <label>排序<select v-model="sort" aria-label="排序"><option v-for="s in sorts" :key="s">{{ s }}</option></select></label>
            <label>评级<select v-model.number="rating" aria-label="筛选评级"><option :value="0">所有评级</option><option v-for="n in 5" :key="n" :value="n">{{ n }} 星</option></select></label>
            <button @click="refresh"><icon-refresh />刷新</button>
          </template>
          <template v-else-if="menu === 'scope'"><button v-for="(name,i) in scopes" :key="name" @click="setScope(i)">{{ name }}</button></template>
          <template v-else-if="menu === 'create'"><small>保存到全局素材库 / {{ folder || '根目录' }}</small><button @click="startName('folder')"><icon-folder-plus />新建文件夹</button><button @click="upload"><icon-upload />上传资产</button></template>
          <template v-else-if="menu === 'rate'"><div class="stars"><button v-for="n in 5" :key="n" :aria-label="'批量评级 '+ n" @click="rate(chosen,n)"><icon-star /></button></div><button @click="rate(chosen,0)">清除评级</button></template>
        </div>
        <form v-if="naming" @submit.prevent="create">
          <input ref="nameInput" v-model.trim="name" :placeholder="naming === 'tag' ? '标签名称' : '文件夹名称'" maxlength="64" />
          <button type="button" @click="naming = undefined">取消</button><button class="primary" :disabled="!name || busy">创建</button>
        </form>
        <div v-if="loading || !filtered.length" class="empty">
          <icon-file-x v-if="!loading" :size="32" />
          <strong>{{ empty }}</strong>
          <button v-if="local && !directoryRoot && !roots.length && !loading" :disabled="busy" @click="connect"><icon-folder-plus />连接本地文件夹</button>
          <button v-if="saved && !scope && !loading" :disabled="busy" @click="upload">上传到全局素材库</button>
          <button v-if="error && !loading" @click="refresh">重新加载</button>
        </div>
        <div v-else ref="scroller" class="scroll" :class="{ list: isList, named: local || saved }" @scroll="context = undefined">
          <section v-for="group in groups" :key="group.day">
            <div v-if="group.day" class="day">{{ group.day }}
              <input v-if="selected.size" type="checkbox" :aria-label="'选择 '+group.day" :checked="allChosen(group.items)" :indeterminate="partial(group.items)" @change="selectGroup(group.items)" />
            </div>
            <div class="grid">
              <article v-for="entry in group.items" :key="entry.id" :class="{ picked: selected.has(entry.id) }" @contextmenu.prevent.stop="more($event, entry)">
                <button class="open" :title="entry.name" :aria-label="entry.name" @click="open(entry)">
                  <div class="tile"><preview :item="entry" />
                    <span v-if="generated && !isList && !selected.size" class="badge">AI生成</span>
                  </div>
                  <span v-if="isList || local || saved" class="name">{{ entry.name }}</span>
                </button>
                <input v-if="entry.kind !== '文件夹'" type="checkbox" class="check" :class="{ visible: selected.size }" :aria-label="'选择 '+entry.name" :checked="selected.has(entry.id)" @change="selectGroup([entry])" />
                <div class="quick">
                  <template v-if="entry.kind !== '文件夹' && !selected.size">
                    <button v-if="!embedded" :aria-label="'添加到画布 '+entry.name" :disabled="!canvasId || busy" @click="insertItems([entry])"><icon-plus /></button>
                    <button :aria-label="'导出 '+entry.name" :disabled="busy" @click="exportItems([entry])"><icon-download /></button>
                  </template>
                  <button :aria-label="'更多 '+entry.name" @click.stop="more($event,entry)"><icon-dots /></button>
                </div>
              </article>
            </div>
          </section>
        </div>
        <small v-if="local && !selected.size" class="total">共 {{ count('全部') }} 个文件</small>
        <footer v-if="chosen.length" class="batch">
          <label><input type="checkbox" :checked="allChosen(media)" :indeterminate="partial(media)" @change="selectGroup(media)" />已选 {{ chosen.length }} 项</label>
          <button @click="selected.clear()">取消</button><button disabled title="未开放删除原件"><icon-trash /></button>
          <button aria-label="批量导出" :disabled="busy" @click="exportItems(chosen)"><icon-download /></button>
          <button aria-label="批量评级" @click.stop="toggle('rate')"><icon-star /></button>
          <button v-if="!saved && chosen.some(item => item.directory)" :disabled="busy" @click="save(chosen.filter(item => item.directory))"><icon-folder />保存到全局素材库</button>
          <button v-if="!embedded" class="primary" :disabled="!canvasId || busy" @click="insertItems(chosen)"><icon-square-plus />添加到画布</button>
        </footer>
      </section>
    </template>
    <template v-else>
      <section ref="stage" class="stage" tabindex="-1"><preview :key="detail.id" :item="detail" full /></section>
      <button v-if="cursor > 0" class="prev" aria-label="上一个" @click="step(-1)"><icon-chevron-left /></button>
      <button v-if="cursor < media.length-1" class="next" aria-label="下一个" @click="step(1)"><icon-chevron-right /></button>
      <aside>
        <header><strong>{{ detail.kind }}</strong><button aria-label="关闭详情" @click="returnToGrid"><icon-x /></button></header>
        <div class="info">
          <p>文件名 <b>{{ detail.name }}</b></p>
          <p v-if="detail.directory">{{ local ? '目录' : '项目' }} <b>{{ leaf(detail.directory) }}</b></p>
          <p v-if="detail.at">创建于 <b>{{ timestamp(detail.at) }}</b></p>
          <p>评级 <span class="stars"><button v-for="n in 5" :key="n" :disabled="busy" :aria-label="n + ' 星'" @click="rate([detail], stars(detail) === n ? 0 : n)"><icon-star :fill="stars(detail) >= n ? 'currentColor' : 'none'" /></button></span></p>
          <template v-if="generated">
            <p>生成信息 <button v-if="detail.prompt" aria-label="复制提示词" @click="copy(detail.prompt)"><icon-copy /></button></p>
            <div class="prompt">{{ detail.prompt }}</div>
            <div class="params"><span v-if="detail.model">{{ detail.model }}</span><span v-for="(value,i) in detail.parameters" :key="i">{{ value }}</span></div>
          </template>
          <template v-if="saved"><p>标签</p><div class="chips"><button v-for="label in labels.slice(1)" :key="label" :disabled="busy" :aria-pressed="hasTag(detail,label)" @click="toggleLabel(detail,label)">{{ label }}</button></div></template>
        </div>
        <footer>
          <button v-if="!embedded" :disabled="!canvasId || busy" @click="insertItems([detail])"><icon-square-plus />添加到画布</button>
          <button v-if="!embedded" class="primary" :disabled="!canLocate(detail) || busy" @click="locate(detail)"><icon-pencil />去画布编辑</button>
          <button class="danger" disabled title="未开放删除原件"><icon-trash /></button>
          <button class="exportOriginal" aria-label="导出原件" :disabled="busy" @click="exportItems([detail])"><icon-download /></button>
          <button v-if="detail.directory" :disabled="busy" @click="save([detail])"><icon-folder />保存到全局素材库</button>
        </footer>
      </aside>
    </template>
    <div v-if="context" class="popup context" :style="{ left: context.x+'px', top: context.y+'px' }" @click.stop>
      <button @click="open(context.item)">打开</button>
      <button v-if="!embedded" :disabled="context.item.kind === '文件夹' || !canvasId || busy" @click="insertItems([context.item])">添加到画布</button>
      <button :disabled="!context.item.directory" @click="reveal(context.item)">在文件管理器中显示</button>
      <button disabled>移动到</button><button disabled>重命名</button>
      <button v-if="local && !directoryRoot && ownRoots.includes(context.item.directory)" :disabled="busy" @click="disconnect(context.item)">移除</button>
      <button disabled class="danger">删除</button>
    </div>
    <p v-if="error || notice" role="status" class="notice" :class="{ error }">{{ error || notice }} <button @click="error = notice = ''"><icon-x /></button></p>
    <workspacePicker ref="picker" hideTrigger />
    <input ref="input" type="file" multiple hidden accept="image/*,video/*,audio/*" @change="uploaded" />
  </component>
</template>
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import { IconFolder, IconFileX, IconUpload, IconSearch, IconX, IconLayoutSidebar, IconMinimize, IconMaximize, IconGridDots,
  IconLayoutGrid, IconAdjustmentsHorizontal, IconPlus, IconChevronDown, IconChevronLeft, IconChevronRight, IconFolderPlus, IconDots,
  IconTrash, IconDownload, IconSquarePlus, IconStar, IconCopy, IconPencil, IconRefresh } from "@tabler/icons-vue";
import http from "@/lib/http";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import { useWorkspaceStore } from "@/stores/workspace";
import workspacePicker from "@/pages/home/workspacePicker.vue";
import preview from "./preview.vue";
import { asFile, browse, download, history, leaf, library, personalUploads, presetTags, root, savePersonal, scopes, tabs, types, update, uploads, view,
  type CanvasReader, type Item, type Kind, type Source } from "./catalog";

const props = withDefaults(defineProps<{ embedded?: boolean; directory?: string; canvasId?: string; readUploads?: CanvasReader;
  insert?: (files: File[], id: string, directory: string) => Promise<number | undefined> }>(), { directory: "", canvasId: "" });
const emit = defineEmits<{ close: []; locate: [canvas: string, node: string] }>();
const workspace = useWorkspaceStore();
const panel = ref<HTMLElement>(), scroller = ref<HTMLElement>(), picker = ref<InstanceType<typeof workspacePicker>>();
const stage = ref<HTMLElement>();
const input = ref<HTMLInputElement>(), nameInput = ref<HTMLInputElement>(), searchInput = ref<HTMLInputElement>();
const expanded = ref(props.embedded), busy = ref(false), loading = ref(false), error = ref(""), notice = ref("");
const source = computed(() => view.source), local = computed(() => source.value === "本地资产"), saved = computed(() => source.value === "我保存的");
const generated = computed(() => source.value === "生成历史");
const scope = ref(0), tag = ref("全部"), kind = ref<Kind>("全部"), sort = ref("时间倒序"), rating = ref(0);
const directoryRoot = ref(""), folder = ref(""), menu = ref(""), query = ref(""), searching = ref(false);
const naming = ref<"folder" | "tag">(), name = ref(""), context = ref<{ item: Item; x: number; y: number }>();
const rows = shallowRef<Item[]>([]), detail = shallowRef<Item>(), selected = ref(new Set<string>());
// 首页的连接和上传单独归属，不借用或修改当前打开的项目。
const owner = props.embedded ? "home" : props.directory;
const ownRoots = computed(() => library.value.roots[owner] ?? []);
const roots = computed(() => props.embedded
  ? [...new Set([...ownRoots.value, ...workspace.projectList.flatMap(p => library.value.roots[p.directory] ?? [])])]
  : ownRoots.value);
const labels = computed(() => ["全部", ...(scope.value === 1 ? ["人物","场景","道具","特效","其他"] : scope.value === 2
  ? ["图片","视频","音频","真人人像"] : [...presetTags, ...library.value.tags])]);
const isList = computed(() => view.list && (local.value || !expanded.value));
const columns = computed(() => expanded.value ? (local.value ? 4 : 3) + view.density : 2);
const sorts = computed(() => local.value && directoryRoot.value ? ["名称正序","名称倒序"] : ["时间倒序","时间正序","名称正序","名称倒序"]);
const stars = (item: Item) => library.value.ratings[item.id] ?? 0;
const hasTag = (item: Item, label: string) => library.value.labels[item.id]?.includes(label) ?? false;
const matches = computed(() => rows.value.filter(item => (!rating.value || stars(item) === rating.value)
  && (tag.value === "全部" || hasTag(item,tag.value))
  && [item.name, item.prompt, item.model].join(" ").toLowerCase().includes(query.value.trim().toLowerCase())));
const count = (type: Kind) => matches.value.filter(item => item.kind !== "文件夹" && (type === "全部" || type === item.kind)).length;
const filtered = computed(() => matches.value.filter(item => kind.value === "全部" || item.kind === kind.value)
  .sort((a,b) => Number(b.kind === "文件夹") - Number(a.kind === "文件夹") || (sort.value.startsWith("名称")
    ? a.name.localeCompare(b.name,"zh-CN",{ numeric: true }) : (a.at ?? 0) - (b.at ?? 0)) * (sort.value.endsWith("倒序") ? -1 : 1)));
function timestamp(at: number) {
  const d = new Date(at);
  return [d.getFullYear(), d.getMonth()+1, d.getDate()].map(n => String(n).padStart(2,"0")).join("-") + " " + d.toTimeString().slice(0,5);
}
const groups = computed(() => {
  const byDay = new Map<string,Item[]>();
  for (const item of filtered.value) {
    const day = item.at && (generated.value || !expanded.value && !local.value && !saved.value) && sort.value.startsWith("时间") ? timestamp(item.at).slice(0,10) : "";
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day)!.push(item);
  }
  return [...byDay].map(([day,items]) => ({ day, items }));
});
const media = computed(() => filtered.value.filter(item => item.kind !== "文件夹"));
const chosen = computed(() => media.value.filter(item => selected.value.has(item.id)));
const cursor = computed(() => media.value.findIndex(item => item.id === detail.value?.id));
const empty = computed(() => loading.value ? "正在读取…" : saved.value && scope.value ? "本地版暂未接入" : error.value ? "部分资产无法读取"
  : query.value || rating.value || kind.value !== "全部" ? "没有匹配的资产" : generated.value ? "暂无生成历史" : local.value && !directoryRoot.value ? (props.embedded ? "尚未连接本地文件夹" : "当前项目尚未连接文件夹") : "当前暂无资产");
let request: AbortController | undefined, disposed = false;
async function refresh() {
  request?.abort();
  const signal = (request = new AbortController()).signal;
  rows.value = [];
  loading.value = true;
  error.value = menu.value = "";
  selected.value.clear();
  context.value = undefined;
  try {
    let items: Item[] = [];
    if (local.value) items = directoryRoot.value ? await browse(directoryRoot.value, folder.value, signal)
      : roots.value.map((path,i) => ({ ...root(path), at: i+1 }));
    else if (saved.value) items = scope.value ? [] : await browse("", folder.value, signal);
    else {
      const projects = new Set(props.directory ? [props.directory] : []);
      if (props.embedded || view.all) {
        for (const project of workspace.projectList) projects.add(project.directory);
      }
      let failures = 0;
      if (!generated.value) {
        try { items.push(...await personalUploads(props.embedded || view.all ? new Set([...projects, "home"]) : projects, signal)); }
        catch { failures++; }
      }
      for (const directory of projects) {
        signal.throwIfAborted();
        try {
          const result = generated.value ? await history(directory, signal, () => failures++)
            : await uploads(directory, signal, directory === props.directory ? props.readUploads : undefined);
          items.push(...result);
        } catch { failures++; }
      }
      if (failures && !signal.aborted) error.value = "部分项目或记录无法读取，可刷新重试";
    }
    if (!signal.aborted) rows.value = [...new Map(items.map(item => [item.id,item])).values()];
  } catch { if (!signal.aborted) error.value = "无法读取目录，请检查位置或权限"; }
  finally { if (!signal.aborted) loading.value = false; }
}
watch([source, directoryRoot, folder, scope, () => view.all], refresh, { immediate: true });
watch([kind, query, tag, rating], () => { selected.value.clear(); scroller.value?.scrollTo(0,0); });
function choose(tab: Source) {
  if (busy.value) return;
  if (tab === source.value) { void refresh(); return; }
  view.source = tab;
  scope.value = rating.value = 0;
  sort.value = "时间倒序";
  home();
}
function home() {
  folder.value = directoryRoot.value = notice.value = menu.value = "";
  tag.value = kind.value = "全部";
  naming.value = undefined;
  stopSearch();
  if (!sorts.value.includes(sort.value)) sort.value = sorts.value[0]!;
}
function up() {
  if (!folder.value) home();
  else { folder.value = folder.value.split("/").slice(0,-1).join("/"); stopSearch(); }
}
function setScope(i: number) { if (!busy.value) { scope.value = i; home(); } }
function toggle(which: string) { context.value = undefined; menu.value = menu.value === which ? "" : which; }
function more(e: MouseEvent, item: Item) {
  menu.value = "";
  const r = panel.value!.getBoundingClientRect();
  context.value = { item, x: Math.max(4,Math.min(r.width-194,e.clientX-r.left)), y: Math.max(4,Math.min(r.height-282,e.clientY-r.top)) };
}
function stopSearch() { query.value = ""; searching.value = false; }
async function search() { searching.value = true; await nextTick(); searchInput.value?.focus(); }
function allChosen(items: Item[]) { return items.length > 0 && items.every(item => selected.value.has(item.id)); }
function partial(items: Item[]) { return !allChosen(items) && items.some(item => selected.value.has(item.id)); }
function selectGroup(items: Item[]) {
  const unset = allChosen(items);
  for (const item of items) if (unset) selected.value.delete(item.id); else selected.value.add(item.id);
}
let wasExpanded = false, scrollTop = 0;
async function open(item: Item) {
  if (busy.value) return;
  context.value = undefined;
  if (item.kind === "文件夹") {
    directoryRoot.value = item.directory;
    folder.value = item.path;
    stopSearch();
    if (!sorts.value.includes(sort.value)) sort.value = sorts.value[0]!;
    return;
  }
  if (selected.value.size) { selectGroup([item]); return; }
  scrollTop = scroller.value?.scrollTop ?? 0;
  wasExpanded = expanded.value;
  detail.value = item;
  if (!expanded.value) await resize(true);
  await nextTick();
  stage.value?.focus({ preventScroll: true });
}
function step(by: number) { const next = media.value[cursor.value+by]; if (next && !busy.value) detail.value = next; }
async function returnToGrid() {
  if (busy.value) return;
  detail.value = undefined;
  if (!wasExpanded) await resize(false);
  await nextTick();
  scroller.value?.scrollTo(0,scrollTop);
}
function canLocate(item: Item) { return item.directory === props.directory && !!item.canvas && !!item.node; }
function locate(item: Item) { if (canLocate(item)) { close(); emit("locate", item.canvas!, item.node!); } }
function close() { if (!busy.value) emit("close"); }
async function resize(large: boolean) {
  if (!(panel.value instanceof HTMLDialogElement)) return;
  panel.value.close();
  expanded.value = large;
  menu.value = "";
  context.value = undefined;
  await nextTick();
  if (disposed) return;
  if (large) panel.value.showModal(); else panel.value.show();
}
function key(e: KeyboardEvent) {
  if (busy.value) return;
  if (e.key === "Escape") {
    e.preventDefault();
    if (context.value || menu.value) { menu.value = ""; context.value = undefined; }
    else if (detail.value) void returnToGrid();
    else if (naming.value) naming.value = undefined;
    else if (searching.value) stopSearch();
    else if (selected.value.size) selected.value.clear();
    else if (props.embedded) return;
    else if (expanded.value) void resize(false);
    else close();
  } else if (detail.value && !(e.target instanceof HTMLMediaElement)) {
    if (e.key === "ArrowLeft") step(-1);
    if (e.key === "ArrowRight") step(1);
  }
}
function outside(e: PointerEvent) {
  if (!(e.target instanceof Element)) return;
  if (!e.target.closest(".popup")) context.value = undefined;
  if (!view.pinned && !expanded.value && !panel.value?.contains(e.target) && !e.target.closest(".toolRail,.el-overlay")) close();
}
let start = 0, initial = 0;
function width(delta: number) { view.width = Math.max(320,Math.min(420,view.width + delta)); }
function startDrag(e: PointerEvent) { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); start = e.clientX; initial = view.width; }
function drag(e: PointerEvent) { if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) width(initial + e.clientX - start - view.width); }
onMounted(() => {
  if (panel.value instanceof HTMLDialogElement) panel.value.show();
  document.addEventListener("pointerdown",outside,true);
});
onBeforeUnmount(() => { disposed = true; request?.abort(); document.removeEventListener("pointerdown",outside,true); });
defineExpose({ busy });
async function run(action: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  menu.value = error.value = notice.value = "";
  context.value = undefined;
  try { await action(); }
  catch (e) { error.value = e instanceof Error ? e.message : "操作未完成，请重试"; }
  finally { busy.value = false; }
}
function connect() {
  return run(async () => {
    const path = await picker.value?.chooseDirectory();
    if (!path || disposed) return;
    const { directory } = await useWorkspaceFiles(path).list();
    await update(({ roots }) => ({ roots: { ...roots, [owner]: [...new Set([...(roots[owner] ?? []),directory])] } }));
    home();
    await refresh();
  });
}
function disconnect(item: Item) {
  return run(async () => {
    await update(({ roots }) => ({ roots: { ...roots, [owner]: (roots[owner] ?? []).filter(path => path !== item.directory) } }));
    await refresh();
    notice.value = "已移除连接，原文件保留";
  });
}
function reveal(item: Item) { return run(() => useWorkspaceFiles(item.directory).reveal(item.path, item.kind === "文件夹")); }
function rate(items: Item[], value: number) {
  return run(() => update(({ ratings }) => ({ ratings: { ...ratings, ...Object.fromEntries(items.map(item => [item.id,value])) } })));
}
function toggleLabel(item: Item, label: string) {
  return run(() => update(({ labels }) => {
    const prev = labels[item.id] ?? [];
    return { labels: { ...labels, [item.id]: prev.includes(label) ? prev.filter(s => s !== label) : [...prev,label] } };
  }));
}
async function startName(type: "folder" | "tag") {
  name.value = menu.value = "";
  naming.value = type;
  await nextTick();
  nameInput.value?.focus();
}
function create() {
  const value = name.value, type = naming.value;
  return run(async () => {
    if (!value || /[\\/:*?"<>|]/.test(value) || /^\.+$/.test(value)) throw new Error("请检查名称");
    if (type === "tag") {
      if (labels.value.includes(value)) throw new Error("标签已存在");
      await update(({ tags }) => ({ tags: [...new Set([...tags,value])] }));
    } else {
      await http({ method: "POST", url: "/api/assets/mkdir", data: { path: [folder.value,value].filter(Boolean).join("/") } });
      tag.value = "全部";
      await refresh();
    }
    naming.value = undefined;
  });
}
function upload() { menu.value = ""; input.value?.click(); }
function uploaded(e: Event) {
  const target = e.target as HTMLInputElement;
  const files = Array.from(target.files ?? []);
  target.value = "";
  if (files.length) void save(files);
}
function save(items: (Item | File)[]) {
  const destination = saved.value ? folder.value : "", label = tag.value;
  return run(async () => {
    const added: Item[] = [];
    for (const item of items) {
      try { added.push(await savePersonal(item instanceof File ? item : await asFile(item),destination)); }
      catch { continue; }
    }
    if (saved.value) {
      stopSearch();
      await refresh();
      if (added.length) {
        try {
          await update(({ labels, imports }) => ({
            imports: { ...imports, ...Object.fromEntries(added.map(item => [item.path, { project: owner, at: Date.now() }])) },
            labels: { ...labels, ...Object.fromEntries(added.map(item => [item.id, label === "全部" ? [] : [label]])) },
          }));
        } catch { throw new Error("文件已保存，但上传记录和标签未能保存"); }
      }
    }
    const result = "已保存 " + added.length + " / " + items.length + " 到全局素材库";
    if (added.length < items.length) error.value = result + "，请检查重名、文件大小和类型";
    else notice.value = result;
  });
}
function insertItems(items: Item[]) {
  const id = props.canvasId, directory = props.directory;
  return run(async () => {
    if (!props.insert || !id || !items.length) return;
    const files = [];
    for (const item of items) files.push(await asFile(item));
    if (disposed || id !== props.canvasId) throw new Error("当前画布已变化");
    const count = await props.insert(files,id,directory);
    if (count !== items.length) throw new Error("已添加 " + (count ?? 0) + " / " + items.length + "，请检查文件和节点支持情况");
    selected.value.clear();
    if (expanded.value || !view.pinned) emit("close");
    else notice.value = "已添加到画布";
  });
}
function exportItems(items: Item[]) { return run(async () => { if (await download(items)) notice.value = "已导出"; }); }
function copy(text: string) { return run(async () => { await navigator.clipboard.writeText(text); notice.value = "提示词已复制"; }); }
</script>
<style scoped lang="scss" src="./index.scss"></style>

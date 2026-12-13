<template>
  <dialog ref="panel" class="plaza" :class="{ expanded, pinned: panelState.pinned && !expanded }" :style="{ '--panelWidth': panelState.width + 'px' }" aria-label="素材广场" @keydown.stop @keydown.esc.prevent="back" @cancel.prevent="back" @wheel.stop>
    <nav aria-label="素材广场分类">
      <header>
        <strong>素材广场</strong>
        <div v-if="!expanded" class="controls">
          <button :title="panelState.pinned ? '取消固定' : '固定侧栏'" :aria-pressed="panelState.pinned" @click="panelState.pinned = !panelState.pinned"><icon-layout-sidebar :size="16" /></button>
          <button aria-label="关闭素材广场" @click="emit('close')"><icon-x :size="16" /></button>
        </div>
      </header>
      <div ref="categoriesBar" class="categories" @wheel.prevent="scrollTabs">
        <button v-for="item in categories" :key="item.name" :class="{ current: category === item.name }" :aria-current="category === item.name ? 'page' : undefined" @click="choose(item.name)">
          <component v-if="expanded" :is="item.icon" :size="17" />{{ item.name }}
        </button>
      </div>
    </nav>
    <div v-if="!expanded" class="resize" role="separator" tabindex="0" aria-orientation="vertical" aria-label="调整广场宽度" :aria-valuenow="panelState.width" aria-valuemin="320" aria-valuemax="420"
      @pointerdown="startDrag" @pointermove="drag" @keydown.left.prevent="setWidth(panelState.width - 10)" @keydown.right.prevent="setWidth(panelState.width + 10)" />
    <mediaPanel v-if="category !== '提示词'" :key="category" ref="media" :kind="category" :expanded="expanded" :insert="insert" :canvasId="canvasId" @resize="resizePanel" @close="emit('close')" />
    <section v-else class="content">
      <header>
        <button disabled title="暂未开放">{{ expanded ? '我的提示词' : '我的' }}</button>
        <strong>官方提示词</strong>
        <button v-if="expanded" disabled title="暂未开放">最近使用</button>
        <div class="controls">
          <button :aria-label="expanded ? '收起素材广场' : '展开素材广场'" @click="resizePanel">
            <icon-minimize v-if="expanded" :size="16" /><template v-else><icon-maximize :size="14" />展开</template>
          </button>
          <button v-if="expanded" aria-label="关闭素材广场" @click="emit('close')"><icon-x :size="16" /></button>
        </div>
      </header>
      <div v-if="!importing && !selected" class="tools">
        <label><icon-search :size="16" /><input v-model="query" type="search" aria-label="搜索提示词预设" placeholder="搜索提示词预设…" /></label>
        <button class="primary" :disabled="busy" @click="openImport"><icon-upload :size="15" />导入{{ expanded ? '原版提示词' : '' }}</button>
      </div>
      <div v-if="importing" class="importBox">
        <strong>导入原版提示词</strong>
        <p>请使用已获授权的 JSON 文件。保留模板标题，将原文填入 prompt。空白项跳过，同名内容有变化时会在确认后替换。</p>
        <a :href="templateUrl" download="素材广场提示词模板.json">下载空白模板（{{ template.length }} 项）</a>
        <input ref="fileInput" hidden type="file" accept=".json,application/json" @change="readFile" />
        <p v-if="pending.length" class="summary">新增 {{ pending.length - replacing.length }} 项，替换 {{ replacing.length }} 项</p>
        <ul v-if="pending.length"><li v-for="item in pending" :key="item.title">{{ item.title }} · {{ item.prompt.length }} 字{{ saved.has(item.title) ? ' · 替换' : '' }}</li></ul>
        <p v-if="error" role="alert">{{ error }}</p>
        <div class="actions">
          <button :disabled="busy" @click="back">取消</button>
          <button :disabled="busy" @click="fileInput?.click()">选择文件</button>
          <button class="primary" :disabled="busy || !pending.length" @click="commit">{{ busy ? '处理中…' : '确认导入' }}</button>
        </div>
      </div>
      <article v-else-if="selected" class="detail">
        <strong>{{ selected.title }}</strong>
        <pre>{{ selected.prompt }}</pre>
        <div class="actions"><span role="status">{{ copyStatus }}</span><button @click="back">返回</button><button class="primary" @click="copyPrompt">复制</button></div>
      </article>
      <template v-else>
        <div class="status">已导入 {{ saved.size }} / {{ template.length }}<span v-if="!saved.size">等待导入已授权的原版正文</span></div>
        <div class="grid">
          <button v-for="item in filtered" :key="item.title" class="card" :disabled="!item.prompt" :title="item.title" @click="selected = item">
            <span :class="{ empty: !item.prompt }">{{ item.prompt || '待导入' }}</span>
            <strong>{{ item.title }}</strong>
          </button>
          <p v-if="!filtered.length">没有匹配的预设</p>
        </div>
      </template>
    </section>
  </dialog>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from "vue";
import { IconSearch, IconUpload, IconX, IconMinimize, IconMaximize, IconLayoutSidebar } from "@tabler/icons-vue";
import { panelState, categories, type Category } from "./catalog";
import mediaPanel from "./mediaPanel.vue";
defineProps<{ insert: (file: File, canvasId: string) => Promise<void>; canvasId: string }>();
const category = computed(() => panelState.category);
const media = ref<InstanceType<typeof mediaPanel>>();
import { settings, saveSettings } from "@/stores/settings";
import template from "./promptTemplate.json";

type Preset = { title: string; prompt: string };
const emit = defineEmits<{ close: [] }>();
const panel = ref<HTMLDialogElement>(), categoriesBar = ref<HTMLElement>(), fileInput = ref<HTMLInputElement>();
const expanded = ref(false), importing = ref(false), busy = ref(false);
const query = ref(""), error = ref(""), copyStatus = ref("");
const pending = ref<Preset[]>([]), selected = ref<Preset>();
const templateUrl = "data:application/json;charset=utf-8," + encodeURIComponent(JSON.stringify(template, null, 2));
const saved = computed(() => {
  const items = (settings.value.stores as { plazaPrompts?: Preset[] } | undefined)?.plazaPrompts;
  return new Map((Array.isArray(items) ? items : []).map(item => [item.title, item.prompt]));
});
const replacing = computed(() => pending.value.filter(item => saved.value.has(item.title)));
const filtered = computed(() => {
  const keyword = query.value.trim().toLowerCase();
  return template.map(({ title }) => ({ title, prompt: saved.value.get(title) ?? "" }))
    .filter(item => (item.title + " " + item.prompt).toLowerCase().includes(keyword));
});

function revealTab() {
  if (!expanded.value) categoriesBar.value?.querySelector(".current")?.scrollIntoView({ block: "nearest", inline: "nearest" });
}
function scrollTabs(event: WheelEvent) {
  const bar = categoriesBar.value;
  if (!bar) return;
  if (expanded.value) bar.parentElement?.scrollBy(0, event.deltaY);
  else bar.scrollLeft += event.deltaY || event.deltaX;
}
async function choose(name: Category) {
  if (name === category.value || busy.value || media.value?.busy) return;
  panelState.category = name;
  await nextTick();
  revealTab();
}
let startX = 0, startWidth = 0;
function startDrag(event: PointerEvent) {
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  startX = event.clientX;
  startWidth = panelState.width;
}
function drag(event: PointerEvent) {
  if ((event.currentTarget as HTMLElement).hasPointerCapture(event.pointerId)) setWidth(startWidth + event.clientX - startX);
}
function setWidth(width: number) {
  panelState.width = Math.min(420, Math.max(320, Math.round(width)));
}
onMounted(() => { panel.value?.show(); revealTab(); });
async function resizePanel() {
  panel.value?.close();
  expanded.value = !expanded.value;
  await nextTick();
  if (expanded.value) panel.value?.showModal();
  else { panel.value?.show(); revealTab(); }
}
function back() {
  if (busy.value || media.value?.back()) return;
  if (category.value !== "提示词") {
    if (expanded.value) void resizePanel();
    else emit("close");
    return;
  }
  if (importing.value) { importing.value = false; pending.value = []; error.value = ""; }
  else if (selected.value) { selected.value = undefined; copyStatus.value = ""; }
  else if (expanded.value) void resizePanel();
  else emit("close");
}
function openImport() {
  copyStatus.value = "";
  selected.value = undefined;
  importing.value = true;
}
async function readFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file || busy.value) return;
  busy.value = true;
  pending.value = [];
  error.value = "";
  try {
    if (file.size > 2 * 1024 * 1024) throw new Error("文件超过 2 MB，请分批导入");
    const rows: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()));
    if (!Array.isArray(rows) || rows.length > template.length) throw new Error("请按空白模板填写 JSON 数组");
    const seen = new Set<string>();
    const changes: Preset[] = [];
    for (const [index, row] of rows.entries()) {
      if (!row || !template.some(item => item.title === row.title) || typeof row.prompt !== "string") throw new Error(`第 ${index + 1} 项的标题或正文格式不符合模板`);
      if (seen.has(row.title)) throw new Error(`标题重复：${row.title}`);
      seen.add(row.title);
      if (row.prompt.length > 50000) throw new Error(`${row.title} 超过 50000 字符`);
      if (row.prompt.trim() && row.prompt !== saved.value.get(row.title)) changes.push({ title: row.title, prompt: row.prompt });
    }
    if (!changes.length) throw new Error("没有可导入的新内容，请检查正文是否为空或与现有版本相同");
    pending.value = changes;
  } catch (cause) {
    error.value = cause instanceof SyntaxError || cause instanceof TypeError ? "请使用 UTF-8 编码的有效 JSON 文件" : cause instanceof Error ? cause.message : "读取文件失败";
  } finally { busy.value = false; }
}
async function commit() {
  if (busy.value || !pending.value.length) return;
  busy.value = true;
  try {
    const changes = pending.value;
    await saveSettings(current => {
      const stores = current.stores as { plazaPrompts?: Preset[] } | undefined;
      const merged = new Map((stores?.plazaPrompts ?? []).map(item => [item.title, item]));
      for (const item of changes) merged.set(item.title, item);
      return { stores: { ...stores, plazaPrompts: [...merged.values()] } };
    });
    pending.value = [];
    importing.value = false;
    query.value = "";
  } catch (cause) { error.value = cause instanceof Error ? cause.message : "保存失败，请重试"; }
  finally { busy.value = false; }
}
async function copyPrompt() {
  if (!selected.value) return;
  try { await navigator.clipboard.writeText(selected.value.prompt); copyStatus.value = "已复制"; }
  catch { copyStatus.value = "请选中正文手动复制"; }
}
</script>

<style scoped lang="scss">
.plaza {
  position: absolute; inset: 0 auto 6px var(--railWidth, 56px); margin: 0; z-index: 7; width: min(var(--panelWidth), 100% - 64px); height: auto;
  background: #141414; color: #f1f1f1; border: 1px solid #303030; border-radius: 16px; padding: 0;
  overflow: hidden; font-size: 13px; color-scheme: dark; box-shadow: 0 12px 38px #0003;
  &[open] { display: flex; flex-direction: column; }
  &.pinned { position: relative; inset: auto; order: 1; flex-shrink: 0; border-radius: 0; }
  .resize { position: absolute; right: 0; top: 0; bottom: 0; width: 5px; cursor: col-resize; touch-action: none; z-index: 5; &:hover { background: #ffffff25; } }
  &::backdrop { background: #0009; }
  &, * { box-sizing: border-box; }
  button, a { display: inline-flex; align-items: center; justify-content: center; gap: 5px; background: transparent; color: #bdbdbd; white-space: nowrap; border: 0; font: inherit; cursor: pointer; min-height: 28px; border-radius: 8px; padding: 0 5px; }
  button:disabled { color: #858585; cursor: default; }
  button:hover:enabled, a:hover { background: #333; color: white; }
  button:focus-visible, a:focus-visible { outline: 1px solid #61d7ff; outline-offset: -1px; }
  .primary { background: #f8f8f8; color: #171717; height: 32px; padding: 0 11px; &:disabled { background: #333; } }
  header, .controls, .tools, .actions { display: flex; align-items: center; gap: 6px; }
  header { padding: 0 12px; height: 54px; flex-shrink: 0; }
  nav { min-width: 0; border-bottom: 1px solid #292929; header { padding-left: 16px; justify-content: space-between; } }
  .categories { display: flex; overflow-x: auto; scrollbar-width: none; padding: 0 10px; gap: 12px; mask-image: linear-gradient(90deg,transparent,#000 12px,#000 calc(100% - 12px),transparent);
    button { flex-shrink: 0; min-width: 44px; height: 38px; font-weight: 600; border-radius: 0; }
    .current { color: #fff; border-bottom: 1px solid white; }
  }
  .content { display: flex; flex: 1; flex-direction: column; min-width: 0; min-height: 0; }
  .controls { margin-left: auto; }
  .tools { padding: 0 12px 14px; justify-content: space-between;
    label { background: #2a2a2a; padding: 0 9px; height: 32px; border-radius: 9px; display: flex; align-items: center; gap: 6px; width: 240px; min-width: 0; color: #aaa; &:focus-within { box-shadow: 0 0 0 1px #888; } }
    input { font: inherit; min-width: 0; flex: 1; background: transparent; color: white; border: 0; outline: 0; }
  }
  .status { display: flex; justify-content: space-between; font-size: 12px; padding: 0 14px 12px; color: #aaa; }
  .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-rows: max-content; overflow-y: auto; padding: 2px 12px 16px; gap: 18px 12px; align-content: start; scrollbar-width: thin; }
  .card { display: block; min-width: 0; padding: 0; text-align: left; color: inherit;
    span { display: block; width: 100%; aspect-ratio: 3 / 4; background: linear-gradient(#303030,#222); border: 1px solid #383838; padding: 10px 13px; white-space: pre-wrap; overflow-wrap: anywhere; overflow: hidden; line-height: 18px; border-radius: 16px; color: #ccc; font-size: 12px; }
    span:not(.empty) { mask-image: linear-gradient(black 80%, transparent); }
    span.empty { display: grid; place-items: center; background: #202020; border-color: #2d2d2d; color: #888; }
    strong { display: block; padding: 8px 3px 0; text-overflow: ellipsis; overflow: hidden; }
    &:enabled:hover { background: transparent; span { border-color: #eee; } }
  }
  .importBox, .detail { overflow-y: auto; padding: 16px; margin: 8px 12px; border-radius: 14px; background: #212121; line-height: 1.7; overflow-wrap: anywhere;
    p, ul { color: #bababa; } ul { padding-left: 18px; } [role=alert] { color: #ffa39c; }
    a { color: #8ddbf6; padding: 0; }
    pre { white-space: pre-wrap; font: inherit; user-select: text; }
    .actions { justify-content: flex-end; flex-wrap: wrap; margin-top: 16px; }
  }
  &.expanded { position: fixed; inset: min(48px, 6vh) 0 0; margin: auto; width: min(1200px, 96vw); height: min(780px, 90vh); max-width: none; max-height: none; flex-direction: row; background: #161616; border-radius: 24px; font-size: 14px;
    nav { width: min(180px, 22vw); border-right: 1px solid #292929; border-bottom: 0; overflow-y: auto; }
    .categories { flex-direction: column; padding: 0 8px; gap: 6px; mask-image: none; button:first-child { margin-bottom: 12px; }
      button { justify-content: flex-start; gap: 12px; padding-left: 10px; height: 36px; border-radius: 10px; }
      .current { background: #282828; border: 0; }
    }
    .tools { padding: 2px 16px 12px; }
    .grid { grid-template-columns: repeat(6,minmax(0,1fr)); padding-inline: 16px; font-size: 13px; }
    .importBox, .detail { width: min(580px, 94%); margin: auto; padding: 26px; }
    @media(max-width: 1050px) { .grid { grid-template-columns: repeat(4,minmax(0,1fr)); } }
    @media(max-width: 760px) { .grid { grid-template-columns: repeat(2,minmax(0,1fr)); } header > button { display: none; } }
  }
}
</style>

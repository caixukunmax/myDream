<template>
  <section class="directorLibrary" aria-label="导演风格色卡">
    <header class="libraryHeader"><div><h2><icon-palette :size="19" />导演风格色卡</h2><span>{{ filtered.length }} / {{ catalog.length }} 个条目，{{ cardCount }} 套电影色卡</span></div></header>
    <div class="libraryToolbar"><el-input v-model="query" clearable placeholder="搜索导演中文名、英文名或风格" aria-label="搜索导演风格" :prefixIcon="IconSearch" /></div>
    <el-alert v-if="error" :title="error" type="error" :closable="false" showIcon><el-button text @click="loadCatalog">重试</el-button></el-alert>
    <div v-loading="loading" class="libraryBody">
      <aside class="categorySidebar" aria-label="导演风格分类">
        <button type="button" :class="{ selected: !category }" :aria-pressed="!category" @click="category = ''">全部风格<span>{{ catalog.length }}</span></button>
        <button v-for="item in categories" :key="item.name" type="button" :class="{ selected: category === item.name }" :aria-pressed="category === item.name" @click="category = item.name">{{ item.name }}<span>{{ item.count }}</span></button>
      </aside>
      <section class="directorResults" aria-label="导演色卡列表">
        <div class="directorGrid">
          <button v-for="director in displayed" :key="director.id" class="directorCard" type="button" :aria-label="'查看导演色卡：' + director.nameZh" @click="openDirector(director)">
            <div class="paletteStrip" aria-hidden="true"><span v-for="(color, index) in director.primary" :key="index" :style="{ backgroundColor: color.hex }" /></div>
            <strong>{{ director.nameZh }}</strong><small class="englishName">{{ director.nameEn }}</small><p>{{ director.definition }}</p>
            <div class="cardMeta"><span>{{ director.category }}</span><span v-if="director.cardCount">电影色卡 {{ director.cardCount }} 套</span></div>
          </button>
        </div>
        <el-empty v-if="!loading && !error && !filtered.length" description="没有符合条件的导演" :imageSize="70" />
        <el-button v-if="displayed.length < filtered.length" class="loadMore" @click="visibleLimit += 60">加载更多 · 还有 {{ filtered.length - displayed.length }} 个条目</el-button>
      </section>
    </div>
    <el-dialog v-model="detailVisible" class="directorDetailDialog" :title="selectedSummary ? `${selectedSummary.nameZh} / ${selectedSummary.nameEn}` : '导演风格色卡'" width="min(1120px, calc(100vw - 32px))" alignCenter appendToBody>
      <div v-loading="detailLoading" class="directorDetail">
        <el-alert v-if="detailError" :title="detailError" type="error" :closable="false" showIcon><el-button v-if="selectedSummary" text @click="openDirector(selectedSummary)">重试</el-button></el-alert>
        <template v-if="selected">
          <p class="definition">{{ selected.definition }}</p>
          <el-tabs v-model="detailTab" aria-label="导演资料内容">
            <el-tab-pane label="配色与风格" name="palette">
              <h3>{{ selected.source.startsWith('导演色卡蒸馏/') ? '风格档案主色' : '电影参考配色' }}</h3>
              <div class="colorGrid"><div v-for="(color, index) in selected.primary" :key="index" class="colorItem"><span class="colorSwatch" :style="{ backgroundColor: color.hex }" /><strong>{{ color.hex }}</strong><small>{{ color.name_zh }}{{ color.ratio !== undefined ? ` ${Math.round(color.ratio * 100)}%` : '' }}</small></div></div>
              <template v-if="selected.emotional.length"><h3>情绪配色</h3><div class="emotionalColors"><span v-for="(color, index) in selected.emotional" :key="index"><i :style="{ backgroundColor: color.hex }" />{{ color.name_zh }} {{ color.hex }}</span></div></template>
              <dl v-if="selected.profile.lighting || selected.profile.framing || selected.profile.grading" class="styleNotes"><template v-if="selected.profile.lighting"><dt>光线</dt><dd>{{ selected.profile.lighting }}</dd></template><template v-if="selected.profile.framing"><dt>构图与摄影</dt><dd>{{ selected.profile.framing }}</dd></template><template v-if="selected.profile.grading"><dt>调色与材质</dt><dd>{{ selected.profile.grading }}</dd></template></dl>
              <div v-for="card in selected.cards" :key="card.id" class="filmCard"><h3>电影截图取色色卡</h3><el-image :src="thumbnail(card.image)" :initialIndex="selected.cards.indexOf(card)" :previewSrcList="selected.cards.map(item => assetUrl(item.image))" fit="contain" previewTeleported /><p class="sourcePath">来源：{{ card.source }}</p><details v-if="card.sources"><summary>电影画面来源</summary><pre>{{ card.sources }}</pre></details></div>
              <details v-if="selected.document" class="originalDocument"><summary>查看完整导演风格档案</summary><pre>{{ selected.document }}</pre></details>
            </el-tab-pane>
            <el-tab-pane label="提示词" name="prompts">
              <div class="promptControls"><el-select v-model="promptKind" aria-label="提示词平台与来源"><el-option v-for="item in selected.prompts" :key="item.kind" :label="item.kind" :value="item.kind" /></el-select><el-select v-if="promptBlocks.length > 1" v-model="promptIndex" aria-label="提示词模板"><el-option v-for="(item, index) in promptBlocks" :key="index" :label="item.title" :value="index" /></el-select><el-button type="primary" :disabled="!currentPrompt" @click="copyPrompt">复制提示词</el-button></div>
              <p class="promptNote">不同来源的色值分别保留；复制内容以当前模板为准。原模板的平台参数请按实际模型确认。</p>
              <div v-if="promptColors.length" class="emotionalColors"><span v-for="hex in promptColors" :key="hex"><i :style="{ backgroundColor: hex }" />{{ hex }}</span></div>
              <pre class="promptText" tabindex="0" aria-label="当前提示词正文">{{ currentPrompt }}</pre>
              <details v-if="promptDocument" class="originalDocument"><summary>查看当前模板原文</summary><pre>{{ promptDocument.text }}</pre></details>
            </el-tab-pane>
          </el-tabs>
          <p class="sourcePath">档案来源：{{ selected.source }}</p>
        </template>
      </div>
    </el-dialog>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onScopeDispose, ref, shallowRef, watch } from "vue";
import { ElAlert, ElButton, ElDialog, ElEmpty, ElImage, ElInput, ElMessage, ElOption, ElSelect, ElTabPane, ElTabs, vLoading } from "element-plus";
import { IconPalette, IconSearch } from "@tabler/icons-vue";

type PaletteColor = { hex: string; name_zh?: string; ratio?: number };
type DirectorSummary = { id: string; nameZh: string; nameEn: string; category: string; definition: string; primary: PaletteColor[]; cardCount: number };
type DirectorDetail = DirectorSummary & { emotional: PaletteColor[]; source: string; document: string; profile: { lighting?: string; framing?: string; grading?: string }; cards: { id: string; source: string; image: string; sources: string }[]; prompts: { kind: string; text: string }[] };
const props = defineProps<{ active: boolean }>();
const catalog = shallowRef<DirectorSummary[]>([]), selected = shallowRef<DirectorDetail>(), selectedSummary = shallowRef<DirectorSummary>();
const loading = ref(false), error = ref(""), query = ref(""), category = ref(""), visibleLimit = ref(60);
const detailVisible = ref(false), detailLoading = ref(false), detailError = ref(""), detailTab = ref("palette"), promptKind = ref(""), promptIndex = ref(0);
const detailCache = new Map<string, DirectorDetail>();
const lifetime = new AbortController();
let detailRequest: AbortController | undefined;
const thumbnail = (path: string) => assetUrl(document.documentElement.hasAttribute("data-local-resources") ? path.replace("images/", "thumbs/").replace(/\.png$/, ".jpg") : path);
const assetUrl = (path: string) => `${import.meta.env.BASE_URL}directorStyles/${path}`;
const categories = computed(() => [...new Set(catalog.value.map(item => item.category))].map(name => ({ name, count: catalog.value.filter(item => item.category === name).length })));
const cardCount = computed(() => catalog.value.reduce((count, item) => count + item.cardCount, 0));
const searchText = (value: string) => value.normalize("NFKD").replace(/\p{M}/gu, "").toLocaleLowerCase().replace(/[\s·._-]/g, "");
const filtered = computed(() => {
  const needle = searchText(query.value);
  return catalog.value.filter(item => (!category.value || item.category === category.value) && (!needle || searchText(`${item.nameZh} ${item.nameEn} ${item.definition} ${item.category}`).includes(needle)));
});
const displayed = computed(() => filtered.value.slice(0, visibleLimit.value));
const promptDocument = computed(() => selected.value?.prompts.find(item => item.kind === promptKind.value));
const promptBlocks = computed(() => {
  const text = promptDocument.value?.text || "";
  const blocks: { title: string; text: string }[] = [];
  let heading = "通用提示词", body: string[] | undefined;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) {
      if (body) { if (body.join("\n").trim()) blocks.push({ title: heading, text: body.join("\n").trim() }); body = undefined; }
      else body = [];
    } else if (body) body.push(line);
    else if (/^#{1,6}\s/.test(line)) heading = line.replace(/^#+\s*/, "");
    else for (const match of line.matchAll(/`([^`]+)`/g)) if (match[1].length >= 40) blocks.push({ title: heading, text: match[1] });
  }
  return blocks.length ? blocks : text ? [{ title: "完整色彩提示词", text }] : [];
});
const currentPrompt = computed(() => promptBlocks.value[promptIndex.value]?.text || "");
const promptColors = computed(() => [...new Set(currentPrompt.value.match(/#[0-9a-f]{6}\b/gi) || [])]);
watch([query, category], () => { visibleLimit.value = 60; });
watch(promptKind, () => { promptIndex.value = 0; });
watch(() => props.active, active => { if (!active) detailVisible.value = false; });
onMounted(loadCatalog);
onScopeDispose(() => { lifetime.abort(); detailRequest?.abort(); });

async function loadCatalog() {
  if (loading.value) return;
  loading.value = true; error.value = "";
  try {
    const response = await fetch(assetUrl("catalog.json"), { signal: lifetime.signal });
    if (!response.ok) throw new Error("导演资料目录读取失败");
    const data: unknown = await response.json();
    if (!Array.isArray(data) || data.length > 1000 || !data.every(item => item && /^\w+$/.test(item.id) && typeof item.nameZh === "string" && typeof item.nameEn === "string" && typeof item.category === "string" && typeof item.definition === "string" && Array.isArray(item.primary) && item.primary.every((color: PaletteColor) => /^#[0-9a-f]{6}$/i.test(color.hex)) && Number.isSafeInteger(item.cardCount))) throw new Error("导演资料目录格式无效");
    catalog.value = data;
  } catch (cause) { if (!lifetime.signal.aborted) error.value = cause instanceof Error ? cause.message : "读取导演资料失败"; }
  finally { loading.value = false; }
}
async function openDirector(director: DirectorSummary) {
  detailRequest?.abort();
  const request = new AbortController(); detailRequest = request;
  selectedSummary.value = director; selected.value = undefined; detailVisible.value = true; detailLoading.value = true; detailError.value = ""; detailTab.value = "palette";
  try {
    let detail = detailCache.get(director.id);
    if (!detail) {
      const response = await fetch(assetUrl(`details/${director.id}.json`), { signal: request.signal });
      if (!response.ok) throw new Error("导演详情读取失败");
      const value = await response.json() as DirectorDetail;
      if (value.id !== director.id || !Array.isArray(value.prompts) || !value.prompts.every(item => typeof item.kind === "string" && typeof item.text === "string") || !Array.isArray(value.cards) || !value.cards.every(item => /^images\/card\d{3}(?:Variant\d+)?\.png$/.test(item.image)) || !Array.isArray(value.emotional) || !value.emotional.every(color => /^#[0-9a-f]{6}$/i.test(color.hex))) throw new Error("导演详情格式无效");
      detail = value; detailCache.set(director.id, detail);
    }
    if (request.signal.aborted) return;
    selected.value = detail; promptKind.value = detail.prompts[0]?.kind || ""; promptIndex.value = 0;
  } catch (cause) { if (!request.signal.aborted) detailError.value = cause instanceof Error ? cause.message : "读取导演详情失败"; }
  finally { if (detailRequest === request) detailLoading.value = false; }
}
async function copyPrompt() {
  if (!currentPrompt.value) return;
  try { await navigator.clipboard.writeText(currentPrompt.value); ElMessage.success("提示词已复制"); }
  catch { ElMessage.error("复制失败，请选择正文手动复制"); }
}
</script>

<style scoped lang="scss">
.directorLibrary {
  display: flex; flex-direction: column; height: 100%; min-height: 0; color: var(--el-text-color-primary);
  .libraryHeader { padding: 12px 16px; border-bottom: 1px solid var(--el-border-color-lighter); > div, h2 { display: flex; align-items: center; gap: 12px; } h2 { margin: 0; font-size: 18px; } span { font-size: 12px; color: var(--el-text-color-secondary); } }
  .libraryToolbar { padding: 10px 16px; border-bottom: 1px solid var(--el-border-color-lighter); }
  .libraryBody { display: flex; flex: 1; min-height: 0;
    .categorySidebar { width: 200px; flex-shrink: 0; overflow-y: auto; padding: 10px; border-right: 1px solid var(--el-border-color-lighter);
      button { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; padding: 10px; border: 0; border-radius: 6px; background: transparent; color: inherit; text-align: left; cursor: pointer; font: inherit; font-size: 12px; span { color: var(--el-text-color-secondary); } &:hover { background: var(--el-fill-color-light); } &.selected { color: var(--el-color-primary); background: var(--el-color-primary-light-9); } }
    }
    .directorResults { flex: 1; min-width: 0; overflow-y: auto; padding: 14px;
      .directorGrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 14px;
        .directorCard { display: flex; flex-direction: column; overflow: hidden; padding: 0 0 12px; border: 1px solid var(--el-border-color); border-radius: 10px; background: var(--el-bg-color); color: inherit; text-align: left; font: inherit; cursor: pointer; &:hover, &:focus-visible { border-color: var(--el-color-primary); } > strong, > small, > p, > div.cardMeta { margin-left: 12px; margin-right: 12px; } > strong { margin-top: 12px; font-size: 15px; } .englishName { margin-top: 4px; color: var(--el-text-color-secondary); } p { flex: 1; font-size: 12px; line-height: 1.6; } .cardMeta { display: flex; flex-wrap: wrap; gap: 6px; font-size: 11px; color: var(--el-text-color-secondary); }
          .paletteStrip { display: flex; height: 84px; width: 100%; span { flex: 1; min-width: 0; } }
        }
      }
      .loadMore { display: block; margin: 18px auto 0; }
    }
  }
}
.directorDetail {
  min-height: 180px; max-height: 74vh; overflow-y: auto; .definition { margin-top: 0; color: var(--el-text-color-secondary); } h3 { font-size: 14px; margin: 16px 0 10px; }
  .colorGrid { display: grid; grid-template-columns: repeat(auto-fit, minmax(100px, 1fr)); gap: 10px; .colorItem { display: flex; flex-direction: column; gap: 5px; .colorSwatch { height: 66px; border: 1px solid var(--el-border-color); border-radius: 6px; } strong { font-size: 12px; } small { color: var(--el-text-color-secondary); } } }
  .emotionalColors { display: flex; flex-wrap: wrap; gap: 12px; margin: 12px 0; span { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; } i { width: 18px; height: 18px; border: 1px solid var(--el-border-color); border-radius: 4px; } }
  .styleNotes { display: grid; grid-template-columns: 90px 1fr; gap: 10px; font-size: 13px; line-height: 1.6; dt { font-weight: 600; } dd { margin: 0; } }
  .filmCard { .el-image { display: block; width: 100%; height: min(430px, 46vh); background: var(--el-fill-color-light); } }
  .promptControls { display: flex; flex-wrap: wrap; gap: 10px; .el-select { width: 230px; } }
  .promptNote, .sourcePath { font-size: 12px; color: var(--el-text-color-secondary); overflow-wrap: anywhere; }
  pre { white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; line-height: 1.7; font-size: 13px; }
  .promptText { padding: 16px; border: 1px solid var(--el-border-color); border-radius: 8px; max-height: 48vh; overflow: auto; background: var(--el-fill-color-light); }
  .originalDocument { margin-top: 16px; } details { summary { cursor: pointer; font-size: 13px; } pre { max-height: 50vh; overflow: auto; } }
}
@media (max-width: 720px) { .directorLibrary .libraryBody .categorySidebar { width: 145px; } .directorLibrary .libraryHeader > div { flex-wrap: wrap; } }
</style>

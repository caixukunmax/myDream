<template>
  <article class="storyboardShot" :data-shot-id="shot.id">
    <header>
      <template v-if="editing">
        <div class="shotMetadata"><label>镜号<input :value="shot.number" @change="patchField('number', $event)"></label><label>镜头名称<input :value="shot.title" @change="patchField('title', $event)"></label><label>估时（秒）<input type="number" min="0" max="86400" step="0.1" :value="shot.duration" @change="emit('patch', { duration: Number(($event.target as HTMLInputElement).value) })"></label></div>
      </template>
      <template v-else><div><span class="shotNumber">{{ shot.number }}</span><h2>{{ shot.title || '未命名镜头' }}</h2></div><span>{{ shot.duration }}秒</span></template>
      <button v-if="library.available" type="button" class="shotLibraryButton" :aria-label="`${shot.number} 从提示词库选用`" @mousedown.prevent @click="openLibrary">提示词库</button>
    </header>
    <div class="shotBody">
      <section class="shotPictures" aria-label="镜头参考图" :data-reference-zone="shot.id">
        <div class="mainPictures" :class="{ comparing: compare && shot.references.length > 1 }">
          <button v-if="current" class="pictureButton" title="放大参考图" @click="emit('enlarge', current)"><mediaImage :reference="current" :files="files" /></button>
          <p v-else class="noPicture">本镜暂无参考图</p>
          <button v-if="compare && second" class="pictureButton" title="放大对比图" @click="emit('enlarge', second)"><mediaImage :reference="second" :files="files" /></button>
        </div>
        <div v-if="current" class="pictureCaption"><span>{{ current.label }}<small>{{ current.purpose }}</small></span><b>{{ current.id === shot.primaryRefId ? '主图' : shot.primaryRefId ? '参考图' : '未设置主图' }}</b></div>
        <div class="referenceStrip">
          <button v-for="reference in shot.references" :key="reference.id" class="referenceThumb" :class="{ current: current?.id === reference.id, dropBefore: dropBeforeId === reference.id, dropAfter: dropAtEnd && reference.id === shot.references.at(-1)?.id }" :aria-pressed="current?.id === reference.id" :title="reference.label" :data-reference-id="reference.id" draggable="false" @dragstart.prevent @pointerdown="selected = reference.id; emit('referencePointerStart', reference.id, $event)" @contextmenu.stop.prevent="openReferenceMenu(reference.id, $event)" @click="selected = reference.id">
            <mediaImage :reference="reference" :files="files" /><span>{{ reference.label }}{{ reference.id === shot.primaryRefId ? ' · 主图' : '' }}</span>
          </button>
        </div>
        <div class="pictureActions"><button :disabled="referenceBusy" @click="emit('upload')">添加参考图</button><button :disabled="referenceBusy" @click="emit('canvas')">从画布选择</button><button v-if="shot.references.length > 1" :aria-pressed="compare" @click="compare = !compare">{{ compare ? '关闭对比' : '两图对比' }}</button></div>
        <div v-if="current" class="referenceActions" aria-label="所选参考图操作"><button :disabled="referenceBusy || current.id === shot.primaryRefId" @click="referenceCommand('primary')">设为主图</button><button :disabled="referenceBusy" @click="referenceCommand('create')">新建分镜</button><button :disabled="referenceBusy" @click="referenceCommand('move')">移动到…</button><button :disabled="referenceBusy" @click="referenceCommand('remove')">删除</button></div>
        <div v-if="editing && current" class="referenceEditor">
          <label>图片名称<input :value="current.label" @change="patchReference('label', ($event.target as HTMLInputElement).value)"></label>
          <label>参考用途<input :value="current.purpose" @change="patchReference('purpose', ($event.target as HTMLInputElement).value)"></label>
          <label v-if="compare">对比图片<select v-model="secondId"><option v-for="reference in shot.references.filter(item => item.id !== current?.id)" :key="reference.id" :value="reference.id">{{ reference.label }}</option></select></label>
          <div class="pictureActions"><button :disabled="referenceBusy || shot.references[0]?.id === current.id" @click="moveReference(-1)">前移</button><button :disabled="referenceBusy || shot.references.at(-1)?.id === current.id" @click="moveReference(1)">后移</button></div>
        </div>
      </section>
      <section ref="promptSurface" class="shotDetails" :class="{ promptEditing }" aria-label="镜头提示词" @pointermove="previewAtPointer" @pointerup="previewAtPointer" @pointerleave="clearEditorPreview" @focusout="leavePrompt">
        <p class="shotPrompt" :role="promptEditing ? undefined : 'button'" :tabindex="promptEditing ? -1 : 0" :aria-hidden="promptEditing || undefined" aria-label="编辑镜头提示词" @click="editPrompt" @keydown.enter.prevent="editPrompt" @keydown.space.prevent="editPrompt"><template v-for="segment in promptSegments" :key="segment.start"><promptReference v-if="segment.name !== undefined" :ref="value => setPromptReference(segment.start, value)" :name="segment.name" :text="segment.text" :matches="segment.matches" :files="files" :editing="promptEditing" /><template v-else>{{ segment.text }}</template></template><span v-if="displayPrompt.endsWith('\n')" aria-hidden="true">&#8203;</span></p>
        <textarea v-if="promptEditing" ref="promptInput" v-model="promptDraft" class="promptEditor" role="combobox" aria-label="镜头提示词" aria-autocomplete="list" aria-haspopup="listbox" :aria-expanded="!!materialQuery" :aria-controls="materialQuery ? materialListId : undefined" :aria-activedescendant="materialQuery && activeMaterial >= 0 ? `${materialListId}-${activeMaterial}` : undefined" spellcheck="false" wrap="soft" @input="promptInputChanged" @keydown="promptKeydown" @keyup="refreshMaterialQuery" @select="refreshMaterialQuery" @click="refreshMaterialQuery" @compositionstart="startComposition" @compositionend="endComposition" />
        <promptMaterialMenu v-if="materialQuery" ref="materialMenu" :items="materialOptions" :anchor="materialAnchor" :listId="materialListId" :files="files" @select="insertMaterial" @active="activeMaterial = $event" />
      </section>
    </div>
    <el-popover v-if="contextMenu" effect="light" :popperStyle="{ background: '#fff', color: '#263142', padding: '6px' }" :visible="true" virtualTriggering :virtualRef="contextAnchor" :appendTo="contextContainer" placement="bottom-start" :width="160" :showArrow="false" :triggerKeys="[]"><div ref="contextPanel" class="referenceContext" role="menu" aria-label="参考图操作" @keydown.esc.stop.prevent="contextMenu = undefined"><button v-for="item in referenceCommands" :key="item.type" role="menuitem" :disabled="referenceBusy || (item.type === 'primary' && current?.id === shot.primaryRefId)" @click="referenceCommand(item.type)">{{ item.label }}</button></div></el-popover>
  </article>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import { ElPopover } from "element-plus";
import type { WorkspaceFiles } from "@toonflow/nodes-scaffold/runtime";
import type { MediaReference, PromptMaterialOption, PromptMedia, Shot } from "./artifact";
import { findNamedPromptReferences } from "@toonflow/node-shared/namedPromptReferences";
import { shotPrompt } from "./artifact";
import mediaImage from "./mediaImage.vue";
import promptReference from "./promptReference.vue";
import promptMaterialMenu from "./promptMaterialMenu.vue";
import { usePromptLibrary } from "@toonflow/node-shared/promptLibrary";
import type { ReferenceAction } from "./referenceActions";
const props = defineProps<{ shot: Shot; files: WorkspaceFiles; editing: boolean; promptMedia: PromptMedia[]; referenceBusy: boolean; dropBeforeId?: string | null; dropAtEnd?: boolean }>();
const emit = defineEmits<{ patch: [patch: Partial<Shot>]; upload: []; canvas: []; enlarge: [reference: MediaReference]; referenceAction: [action: ReferenceAction]; referenceDialog: [mode: "create" | "move", referenceId: string]; referencePointerStart: [referenceId: string, event: PointerEvent] }>();
const selected = ref("");
const secondId = ref("");
const compare = ref(false);
const contextMenu = ref<{ x: number; y: number }>();
const contextPanel = ref<HTMLElement>();
const contextContainer = ref<HTMLElement>(document.body);
const contextAnchor = { getBoundingClientRect: () => new DOMRect(contextMenu.value?.x || 0, contextMenu.value?.y || 0, 0, 0) };
const referenceCommands = [{ type: "primary", label: "设为主图" }, { type: "create", label: "新建分镜" }, { type: "move", label: "移动到…" }, { type: "remove", label: "删除" }] as const;
const promptEditing = ref(false);
const library = usePromptLibrary();
function openLibrary() {
  const original = promptEditing.value ? promptInput.value?.value ?? promptDraft.value : promptText.value;
  const start = promptInput.value?.selectionStart ?? original.length;
  const end = promptInput.value?.selectionEnd ?? start;
  const shotId = props.shot.id;
  finishPrompt();
  library.open({ kind: "video", label: `${props.shot.number} ${props.shot.title}`, text: original,
    available: () => props.shot.id === shotId,
    async apply(value, mode) {
      if (props.shot.id !== shotId || promptText.value !== original) throw new Error("目标分镜提示词已变化，请重新打开提示词库");
      emit("patch", { prompt: mode === "replace" ? value : original.slice(0, start) + value + original.slice(end) });
      await nextTick();
    },
  });
}
const promptDraft = ref("");
const promptInput = ref<HTMLTextAreaElement>();
const promptSurface = ref<HTMLElement>();
const promptReferences = new Map<number, InstanceType<typeof promptReference>>();
let editorPreview: InstanceType<typeof promptReference> | undefined;
const materialMenu = ref<InstanceType<typeof promptMaterialMenu>>();
const materialQuery = ref<{ start: number; cursor: number; end: number; text: string }>();
const activeMaterial = ref(-1);
const materialListId = `promptMaterials-${props.shot.id}`;
let composing = false;
const materialAnchor = {
  get contextElement() { return promptSurface.value; },
  getBoundingClientRect() {
    const paragraph = promptSurface.value?.querySelector(".shotPrompt");
    if (!paragraph) return new DOMRect();
    let remaining = materialQuery.value?.cursor || 0;
    const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      if (remaining > (text.textContent?.length || 0)) { remaining -= text.textContent?.length || 0; continue; }
      const range = document.createRange();
      range.setStart(text, remaining); range.collapse(true);
      const rect = range.getBoundingClientRect();
      if (rect.height) return rect;
    }
    return paragraph.getBoundingClientRect();
  },
};
const materialOptions = computed<PromptMaterialOption[]>(() => {
  const own: PromptMedia[] = props.shot.references.map(reference => ({ ...reference, kind: "image" }));
  const localLabels = new Set(own.map(media => media.label.trim()));
  const groups = new Map<string, Map<string, PromptMedia>>();
  for (const media of [...own, ...props.promptMedia.filter(item => !localLabels.has(item.label.trim()))]) {
    const label = media.label.trim();
    if (!label || !label.toLocaleLowerCase().includes((materialQuery.value?.text || "").toLocaleLowerCase())) continue;
    if (!groups.has(label)) groups.set(label, new Map());
    groups.get(label)!.set(`${media.kind}:${media.path}`, media);
  }
  return [...groups].flatMap(([label, candidates]) => [...candidates.values()].map(media => ({ ...media, label, unavailable: /["“”\r\n]/.test(label) ? "名称含引号或换行，请先修改素材名称" : candidates.size > 1 ? "存在同名素材，请先使用唯一名称" : "" })));
});
const current = computed(() => props.shot.references.find(item => item.id === selected.value) || props.shot.references.find(item => item.id === props.shot.primaryRefId) || props.shot.references[0]);
const second = computed(() => props.shot.references.find(item => item.id === secondId.value && item.id !== current.value?.id) || props.shot.references.find(item => item.id !== current.value?.id));
const promptText = computed(() => shotPrompt(props.shot));
const displayPrompt = computed(() => promptEditing.value ? promptDraft.value : promptText.value);
const promptSegments = computed(() => {
  const own: PromptMedia[] = props.shot.references.map(reference => ({ ...reference, kind: "image" }));
  const matches = findNamedPromptReferences(displayPrompt.value, [...own, ...props.promptMedia].map(media => ({ id: media.id, name: media.label }))).filter(match => match.role !== "duration");
  const segments: { start: number; text: string; name?: string; matches: PromptMedia[] }[] = [];
  let cursor = 0;
  for (const match of matches) {
    if (match.start > cursor) segments.push({ start: cursor, text: displayPrompt.value.slice(cursor, match.start), matches: [] });
    const local = own.filter(media => media.label.trim() === match.name);
    const candidates = local.length ? local : props.promptMedia.filter(media => media.label.trim() === match.name);
    const unique = [...new Map(candidates.map(media => [`${media.kind}:${media.path}`, media])).values()];
    segments.push({ start: match.start, text: displayPrompt.value.slice(match.start, match.end), name: match.name, matches: unique });
    cursor = match.end;
  }
  if (cursor < displayPrompt.value.length) segments.push({ start: cursor, text: displayPrompt.value.slice(cursor), matches: [] });
  return segments;
});
async function editPrompt() {
  if (promptEditing.value) return;
  promptDraft.value = promptText.value;
  promptEditing.value = true;
  await nextTick();
  promptInput.value?.focus({ preventScroll: true });
}
function finishPrompt() {
  if (!promptEditing.value) return;
  promptDraft.value = promptInput.value?.value ?? promptDraft.value;
  composing = false;
  clearEditorPreview();
  materialQuery.value = undefined;
  promptEditing.value = false;
  if (promptDraft.value !== promptText.value) emit("patch", { prompt: promptDraft.value });
}
function setPromptReference(start: number, value: unknown) {
  if (value) promptReferences.set(start, value as InstanceType<typeof promptReference>);
  else promptReferences.delete(start);
}
function clearEditorPreview() { editorPreview?.leavePreview(); editorPreview = undefined; }
function previewAtPointer(event: PointerEvent) {
  if (!promptEditing.value) return;
  if (materialQuery.value) { clearEditorPreview(); return; }
  if (event.buttons) { clearEditorPreview(); return; }
  const match = [...promptReferences.values()].find(reference => reference.hitTest(event.clientX, event.clientY));
  if (match === editorPreview) return;
  clearEditorPreview(); editorPreview = match; match?.enterPreview();
}
function ownsPromptTarget(target: EventTarget | null) {
  return target instanceof Node && (promptSurface.value?.contains(target) || materialMenu.value?.containsTarget(target) || [...promptReferences.values()].some(reference => reference.containsTarget(target)));
}
function updateMaterialQuery() {
  const input = promptInput.value;
  if (!input || composing || input.selectionStart !== input.selectionEnd) { materialQuery.value = undefined; return; }
  const cursor = input.selectionStart;
  const prefix = input.value.slice(0, cursor);
  const start = prefix.lastIndexOf("@");
  if (start < 0 || (start > 0 && /[a-z\d_@./\\-]/i.test(prefix[start - 1]!))) { materialQuery.value = undefined; return; }
  const raw = prefix.slice(start + 1);
  const quoted = raw.startsWith('"') || raw.startsWith("“");
  const text = quoted ? raw.slice(1) : raw;
  if (text.length > 300 || /["“”\r\n\t]/.test(text) || (!quoted && /[，。！？；：、,!?;:{}<>]/.test(text))) { materialQuery.value = undefined; return; }
  const existing = findNamedPromptReferences(input.value, []).find(match => match.start === start && cursor < match.end);
  materialQuery.value = { start, cursor, end: existing?.end ?? cursor, text };
}
function promptInputChanged(event: Event) {
  clearEditorPreview();
  if (composing || (event as InputEvent).isComposing) return;
  promptDraft.value = (event.target as HTMLTextAreaElement).value;
  updateMaterialQuery();
}
function refreshMaterialQuery(event: Event) {
  if (!materialQuery.value || (event instanceof KeyboardEvent && ["ArrowUp", "ArrowDown"].includes(event.key))) return;
  updateMaterialQuery();
}
function startComposition() { composing = true; materialQuery.value = undefined; }
function endComposition(event: CompositionEvent) { composing = false; promptInputChanged(event); }
function promptKeydown(event: KeyboardEvent) {
  clearEditorPreview();
  if (composing || event.isComposing || event.keyCode === 229 || !materialQuery.value) return;
  if (event.key === "ArrowUp" || event.key === "ArrowDown") {
    event.preventDefault(); event.stopPropagation(); materialMenu.value?.move(event.key === "ArrowDown" ? 1 : -1);
  } else if (event.key === "Enter" && materialMenu.value?.choose()) {
    event.preventDefault(); event.stopPropagation();
  } else if (event.key === "Escape") {
    event.preventDefault(); event.stopPropagation(); materialQuery.value = undefined;
  } else if (event.key === "Tab") materialQuery.value = undefined;
}
async function insertMaterial(media: PromptMaterialOption) {
  const query = materialQuery.value;
  if (!query || media.unavailable) return;
  const token = `@"${media.label}"`;
  promptDraft.value = promptDraft.value.slice(0, query.start) + token + promptDraft.value.slice(query.end);
  materialQuery.value = undefined;
  await nextTick();
  promptInput.value?.focus({ preventScroll: true });
  promptInput.value?.setSelectionRange(query.start + token.length, query.start + token.length);
}
function leavePrompt(event: FocusEvent) {
  if (materialMenu.value?.interactingWithPreview()) return;
  if ([...promptReferences.values()].some(reference => reference.interactingWithPreview())) return;
  if (event.relatedTarget && !ownsPromptTarget(event.relatedTarget)) finishPrompt();
}
function deselectPrompt(event: PointerEvent) {
  if (!(event.target instanceof Node) || !contextPanel.value?.contains(event.target)) contextMenu.value = undefined;
  if (!ownsPromptTarget(event.target)) finishPrompt();
}
onMounted(() => document.addEventListener("pointerdown", deselectPrompt, true));
onBeforeUnmount(() => { document.removeEventListener("pointerdown", deselectPrompt, true); clearEditorPreview(); });
function patchField(key: "number" | "title", event: Event) { emit("patch", { [key]: (event.target as HTMLInputElement).value }); }
function patchReference(key: "label" | "purpose", value: string) { emit("patch", { references: props.shot.references.map(item => item.id === current.value?.id ? { ...item, [key]: value } : item) }); }
function moveReference(direction: number) {
  const references = props.shot.references; const index = references.findIndex(item => item.id === current.value?.id); const target = index + direction;
  if (index < 0 || target < 0 || target >= references.length || !current.value) return;
  emit("referenceAction", { type: "reorder", shotId: props.shot.id, referenceId: current.value.id, beforeId: direction < 0 ? references[target]!.id : references[target + 1]?.id || null });
}
function openReferenceMenu(id: string, event: MouseEvent) {
  selected.value = id; contextContainer.value = document.fullscreenElement instanceof HTMLElement ? document.fullscreenElement : document.body;
  contextMenu.value = { x: event.clientX, y: event.clientY };
}
function referenceCommand(type: "primary" | "create" | "move" | "remove") {
  contextMenu.value = undefined;
  if (!current.value || props.referenceBusy) return;
  if (type === "create" || type === "move") emit("referenceDialog", type, current.value.id);
  else emit("referenceAction", { type, shotId: props.shot.id, referenceId: current.value.id });
}
</script>

<style scoped lang="scss">
.storyboardShot {
  border: 1px solid #dfe4ed; border-radius: 14px; background: #fff; margin-bottom: 24px; overflow: hidden; color: #263142; scroll-margin-top: 18px;
  header { display: flex; align-items: center; justify-content: space-between; padding: 18px 22px; border-bottom: 1px solid #e8edf3; background: #fafbfd;
    > div { display: flex; align-items: center; gap: 14px; } h2 { font-size: 20px; margin: 0; } .shotNumber { font-weight: 700; color: #4265d8; font-size: 17px; } > span { color: #778195; font-size: 14px; }
  }
  .shotBody { display: grid; grid-template-columns: minmax(0,1.8fr) minmax(270px,1fr); gap: 24px; padding: 22px; }
  button { cursor: pointer; border: 1px solid #dce2ed; background: #fff; color: #34455d; border-radius: 6px; padding: 6px 10px; font: inherit; font-size: 12px; &:disabled { opacity: .4; cursor: default; } &:focus-visible { outline: 2px solid #5274e4; } }
  .shotPictures { min-width: 0; }
  .mainPictures { display: grid; gap: 10px; &.comparing { grid-template-columns: 1fr 1fr; } .pictureButton { padding: 0; border: 0; height: auto; aspect-ratio: 16 / 9; width: 100%; } }
  .noPicture { min-height: 230px; display: grid; place-items: center; background: #f1f3f7; border-radius: 8px; color: #7e8898; }
  .pictureCaption { display: flex; justify-content: space-between; align-items: center; padding: 10px 0; font-size: 13px; gap: 12px; span { min-width: 0; overflow-wrap: anywhere; } small { display: block; color: #8690a0; margin-top: 3px; } b { white-space: nowrap; color: #4265d8; font-size: 12px; } }
  .referenceStrip { display: flex; gap: 10px; overflow: auto; padding: 3px 1px 10px; .referenceThumb { flex: 0 0 112px; padding: 3px; border: 2px solid transparent; background: #f3f5f9; &.current { border-color: #5476df; } .artifactImage { height: 68px; } span { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; padding: 4px; } } }
  .pictureActions { display: flex; gap: 8px; flex-wrap: wrap; padding: 4px 0; }
  .referenceActions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 8px; padding-top: 10px; border-top: 1px solid #e8edf3; }
  .referenceThumb.dropBefore { box-shadow: -4px 0 #5476df; } .referenceThumb.dropAfter { box-shadow: 4px 0 #5476df; }
  .referenceEditor { margin-top: 12px; padding: 12px; background: #f6f8fc; border-radius: 8px; }
  .shotDetails { min-width: 0; position: relative; align-self: start; font: 14px/1.8 system-ui;
    &.promptEditing { outline: 2px solid #5274e4; outline-offset: 5px; border-radius: 6px; }
    .shotPrompt,.promptEditor { box-sizing: border-box; margin: 0; border: 0; padding: 0; width: 100%; min-height: 80px; font: inherit; letter-spacing: inherit; white-space: pre-wrap; overflow-wrap: anywhere; word-break: normal; tab-size: 8; }
    .shotPrompt { cursor: text; border-radius: 6px; &:focus-visible { outline: 2px solid #5274e4; outline-offset: 5px; } }
    .promptEditor { position: absolute; inset: 0; height: 100%; overflow: hidden; resize: none; background: transparent; color: transparent; caret-color: #263142; outline: none; border-radius: 0; &::selection { background: #5274e440; color: transparent; } }
  }
  label { display: block; color: #6b788d; font-size: 12px; margin-bottom: 12px; }
  input,textarea,select { display: block; box-sizing: border-box; width: 100%; margin-top: 6px; border: 1px solid #d9e0eb; border-radius: 6px; padding: 8px 10px; background: white; color: #263142; font: 14px/1.6 system-ui; resize: vertical; }
  header .shotMetadata { display: grid; grid-template-columns: minmax(70px,1fr) minmax(120px,4fr) minmax(90px,1fr); width: 100%; label { margin: 0; } }
  @media(max-width:1000px) { .shotBody { grid-template-columns: 1fr; } }
}
.referenceContext { display: grid; gap: 3px; button { border: 0; border-radius: 4px; padding: 8px 10px; text-align: left; background: white; color: #34455d; cursor: pointer; &:hover { background: #edf2ff; } &:disabled { opacity: .4; cursor: default; } } }
</style>

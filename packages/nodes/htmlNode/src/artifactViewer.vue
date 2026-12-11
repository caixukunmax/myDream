<template>
  <section ref="panel" class="artifactViewer" @keydown="keyboard" @dragover="dragOver" @dragleave="dragLeave" @drop="dropReference">
    <header class="viewerToolbar">
      <button class="toolbarButton" aria-label="切换快速导航" @click="sidebar = !sidebar">☰</button>
      <div class="viewerTitle"><strong>{{ artifact.title || 'HTML页面' }}</strong><small>{{ artifact.mode === 'storyboard' ? `${artifact.shots.length}镜 · ${totalDuration}秒` : 'HTML' }}</small></div>
      <span class="saveStatus" :class="{ failed: !!error }" role="status">{{ error ? '保存失败' : dirty ? '尚未保存' : '已保存' }}</span>
      <button v-if="artifact.mode === 'storyboard'" class="toolbarButton" @click="single = !single">{{ single ? '连续浏览' : '单镜浏览' }}</button>
      <button class="toolbarButton" :aria-pressed="editing" @click="editing = !editing">{{ editing ? '浏览' : '编辑' }}</button>
      <button class="toolbarButton" @click="emit('export')">导出HTML</button>
      <button class="toolbarButton" @click="nativeFullscreen">浏览器全屏</button>
      <button class="toolbarButton" aria-label="关闭HTML页面" @click="emit('close')">关闭</button>
    </header>
    <div v-if="error" class="errorBanner" role="alert">{{ error }}<button @click="emit('retry')">重试保存</button><button @click="emit('reload')">重新读取磁盘</button></div>
    <div class="viewerBody">
      <aside v-if="sidebar" class="quickNavigation" aria-label="快速跳转">
        <input v-model="query" class="navigationSearch" aria-label="搜索镜号或标题" placeholder="搜索镜号或标题">
        <div class="navigationList"><button v-for="item in filteredNavigation" :key="item.id" :data-drop-shot-id="artifact.mode === 'storyboard' ? item.id : undefined" :class="{ active: currentId === item.id, dropActive: dropTarget?.shotId === item.id }" :aria-current="currentId === item.id ? 'location' : undefined" @click="goTo(item.id)">
          <mediaImage v-if="item.reference" :reference="item.reference" :files="files" /><span>{{ item.label }}<small v-if="item.detail">{{ item.detail }}</small></span>
        </button></div>
        <div class="navigationActions"><button :disabled="currentIndex <= 0" @click="step(-1)">上一项</button><button :disabled="currentIndex >= navigation.length - 1" @click="step(1)">下一项</button></div>
      </aside>
      <main ref="scroller" class="viewerMain" :class="{ htmlMode: artifact.mode === 'html' }" @scroll="scrolling">
        <template v-if="artifact.mode === 'storyboard'">
          <div v-if="editing" class="documentEditor"><label>标题<input :value="artifact.title" @change="emit('change', { ...artifact, title: ($event.target as HTMLInputElement).value })"></label><button class="toolbarButton" @click="addShot">添加镜头</button></div>
          <p v-if="!artifact.shots.length" class="emptyMessage">还没有镜头，点击编辑后可添加，或通过节点接口导入现有分镜。</p>
          <storyboardShot v-for="shot in visibleShots" :key="shot.id" :shot="shot" :files="files" :editing="editing" :promptMedia="promptMedia" :referenceBusy="referenceBusy" :class="{ dropActive: dropTarget?.shotId === shot.id }" :dropBeforeId="draggingReference && dropTarget?.shotId === shot.id ? dropTarget.beforeId : undefined" :dropAtEnd="!!draggingReference && dropTarget?.shotId === shot.id && dropTarget.beforeId === null" @patch="patchShot(shot.id, $event)" @upload="emit('upload', shot.id)" @canvas="canvasTarget = shot.id; choosingCanvas = true" @enlarge="lightbox = $event" @referenceAction="runReference" @referenceDialog="(mode, referenceId) => referenceRequest = { mode, shotId: shot.id, referenceId }" @referencePointerStart="(referenceId, event) => beginReferencePointer(shot.id, referenceId, event)" />
        </template>
        <template v-else>
          <div v-if="editing" class="htmlEditor">
            <label>标题<input v-model="draftTitle" aria-label="HTML页面标题" @change="applyHtml"></label>
            <textarea v-model="draftHtml" spellcheck="false" aria-label="HTML源码" @change="applyHtml" />
            <button class="toolbarButton" @click="applyHtml">应用HTML</button>
            <h3>页面素材</h3><p>图片可用 &lt;img data-media-id="素材ID"&gt; 引用。</p>
            <div v-for="reference in artifact.media" :key="reference.id" class="htmlMedia"><mediaImage :reference="reference" :files="files" /><span>{{ reference.label }}<code>{{ reference.id }}</code></span></div>
            <div class="navigationActions"><button @click="emit('upload', null)">添加图片</button><button @click="canvasTarget = null; choosingCanvas = true">从画布选择</button></div>
          </div>
          <htmlPreview ref="htmlFrame" :html="artifact.html" :media="artifact.media" :pageState="artifact.pageState" :files="files" @navigation="htmlNavigation = $event" @active="currentId = $event" @state="savePageState" />
        </template>
      </main>
    </div>
    <div v-if="dropTarget" class="referenceDropNotice" role="status">{{ draggingReference ? draggingReference.shotId === dropTarget.shotId ? '调整参考图顺序' : '移动到' : '添加到' }} {{ artifact.shots.find(shot => shot.id === dropTarget?.shotId)?.number }}<small>松手完成</small></div>
    <div v-if="referenceNotice || referenceBusy" class="referenceNotice" role="status"><span>{{ referenceBusy ? '正在保存参考图操作…' : referenceNotice }}</span><button v-if="canUndoReference" class="toolbarButton" :disabled="referenceBusy" @click="undoAction">撤销</button></div>
    <referenceDialog v-if="referenceRequest" :artifact="artifact" :files="files" :mode="referenceRequest.mode" :shotId="referenceRequest.shotId" :referenceId="referenceRequest.referenceId" :busy="referenceBusy" :perform="perform" @close="referenceRequest = undefined" @created="goTo" />
    <div v-if="lightbox" class="imageLightbox" role="dialog" aria-label="参考图放大" @click.self="lightbox = undefined"><button class="toolbarButton" @click="lightbox = undefined">关闭大图</button><mediaImage :reference="lightbox" :files="files" /><p>{{ lightbox.label }} · {{ lightbox.purpose }}</p></div>
    <div v-if="choosingCanvas" class="canvasPicker" role="dialog" aria-label="选择画布参考图"><div class="canvasPickerBody"><header><h2>选择画布图片</h2><button class="toolbarButton" @click="choosingCanvas = false">关闭</button></header><p v-if="!canvasImages.length">当前画布暂无可用图片输出。</p><div class="canvasImageGrid"><button v-for="reference in canvasImages" :key="reference.id" @click="emit('reference', canvasTarget, reference); choosingCanvas = false"><mediaImage :reference="reference" :files="files" /><span>{{ reference.label }}</span></button></div></div></div>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { ElMessage } from "element-plus";
import type { WorkspaceFiles } from "@toonflow/nodes-scaffold/runtime";
import { artifactSchema, blankShot, type Artifact, type MediaReference, type NavigationItem, type PromptMedia, type Shot } from "./artifact";
import mediaImage from "./mediaImage.vue";
import htmlPreview from "./htmlPreview.vue";
import storyboardShot from "./storyboardShot.vue";
import referenceDialog from "./referenceDialog.vue";
import type { ReferenceAction } from "./referenceActions";
const props = defineProps<{ artifact: Artifact; files: WorkspaceFiles; dirty: boolean; error: string; canvasImages: MediaReference[]; canvasMedia: PromptMedia[]; initialId?: string; referenceBusy: boolean; referenceNotice: string; canUndoReference: boolean; performReference: (action: ReferenceAction) => Promise<string | undefined>; uploadReferences: (shotId: string | null, files: File[]) => Promise<void>; undoReference: () => Promise<void> }>();
const emit = defineEmits<{ change: [value: Artifact]; upload: [shotId: string | null]; reference: [shotId: string | null, reference: MediaReference]; close: []; export: []; retry: []; reload: []; position: [id: string] }>();
const panel = ref<HTMLElement>();
const scroller = ref<HTMLElement>();
const htmlFrame = ref<InstanceType<typeof htmlPreview>>();
const editing = ref(false);
const sidebar = ref(true);
const single = ref(false);
const query = ref("");
const currentId = ref(props.initialId || props.artifact.shots[0]?.id || "");
const lightbox = ref<MediaReference>();
const choosingCanvas = ref(false);
const canvasTarget = ref<string | null>(null);
const htmlNavigation = ref<NavigationItem[]>([]);
const draftHtml = ref(props.artifact.html);
const draftTitle = ref(props.artifact.title);
const referenceRequest = ref<{ mode: "create" | "move"; shotId: string; referenceId: string }>();
const draggingReference = ref<{ shotId: string; referenceId: string }>();
const dropTarget = ref<{ shotId: string; beforeId: string | null }>();
let pointerDrag: { shotId: string; referenceId: string; pointerId: number; x: number; y: number; element: HTMLElement } | undefined;
const totalDuration = computed(() => Number(props.artifact.shots.reduce((total, shot) => total + shot.duration, 0).toFixed(2)));
const navigation = computed<NavigationItem[]>(() => props.artifact.mode === "html" ? htmlNavigation.value : props.artifact.shots.map(shot => ({ id: shot.id, label: `${shot.number} ${shot.title}`, detail: `${shot.duration}秒 · ${shot.references.length}张参考`, reference: shot.references.find(item => item.id === shot.primaryRefId) || shot.references[0] })));
const filteredNavigation = computed(() => navigation.value.filter(item => item.label.toLowerCase().includes(query.value.trim().toLowerCase())));
const currentIndex = computed(() => navigation.value.findIndex(item => item.id === currentId.value));
const visibleShots = computed(() => single.value ? props.artifact.shots.filter(shot => shot.id === currentId.value) : props.artifact.shots);
const promptMedia = computed<PromptMedia[]>(() => [...[...props.artifact.media, ...props.artifact.shots.flatMap(shot => shot.references)].map<PromptMedia>(reference => ({ id: reference.id, label: reference.label, path: reference.path, mimeType: reference.mimeType, kind: "image" })), ...props.canvasMedia]);
watch(() => props.artifact.html, value => { draftHtml.value = value; });
watch(() => props.artifact.title, value => { draftTitle.value = value; });
watch(currentId, value => emit("position", value));
watch(navigation, items => { if (!items.some(item => item.id === currentId.value)) currentId.value = items[0]?.id || ""; });
watch(single, () => { void goTo(currentId.value); });
function patchShot(id: string, patch: Partial<Shot>) { emit("change", { ...props.artifact, shots: props.artifact.shots.map(shot => shot.id === id ? { ...shot, ...patch } : shot) }); }
async function perform(action: ReferenceAction) { await nextTick(); return props.performReference(action); }
async function runReference(action: ReferenceAction) { try { await perform(action); } catch (cause) { ElMessage.error(cause instanceof Error ? cause.message : "参考图操作失败"); } }
async function undoAction() { try { await props.undoReference(); } catch (cause) { ElMessage.error(cause instanceof Error ? cause.message : "撤销失败"); } }
function clearDrag() {
  if (pointerDrag?.element.hasPointerCapture(pointerDrag.pointerId)) pointerDrag.element.releasePointerCapture(pointerDrag.pointerId);
  pointerDrag = undefined; draggingReference.value = undefined; dropTarget.value = undefined;
}
function beginReferencePointer(shotId: string, referenceId: string, event: PointerEvent) {
  if (props.referenceBusy || event.button !== 0 || !(event.currentTarget instanceof HTMLElement)) return;
  pointerDrag = { shotId, referenceId, pointerId: event.pointerId, x: event.clientX, y: event.clientY, element: event.currentTarget };
}
function trackReferencePointer(event: PointerEvent) {
  const source = pointerDrag;
  if (!source || event.pointerId !== source.pointerId) return;
  if (props.referenceBusy) { clearDrag(); return; }
  if (!draggingReference.value && Math.hypot(event.clientX - source.x, event.clientY - source.y) < 6) return;
  event.preventDefault();
  if (!draggingReference.value) {
    source.element.setPointerCapture(event.pointerId);
    draggingReference.value = { shotId: source.shotId, referenceId: source.referenceId };
  }
  dropTarget.value = findDropTarget({ target: document.elementFromPoint(event.clientX, event.clientY), clientX: event.clientX }, false);
}
function finishReferencePointer(event: PointerEvent) {
  if (!pointerDrag || event.pointerId !== pointerDrag.pointerId) return;
  const source = draggingReference.value;
  const target = source ? findDropTarget({ target: document.elementFromPoint(event.clientX, event.clientY), clientX: event.clientX }, false) : undefined;
  clearDrag();
  if (!source) return;
  event.preventDefault();
  if (!target || props.referenceBusy) { ElMessage.info("拖放已取消，请拖到高亮目标后松手"); return; }
  void runReference(source.shotId === target.shotId
    ? { type: "reorder", shotId: source.shotId, referenceId: source.referenceId, beforeId: target.beforeId }
    : { type: "move", shotId: source.shotId, referenceId: source.referenceId, targetId: target.shotId, beforeId: target.beforeId });
}
function findDropTarget(event: { target: EventTarget | null; clientX: number }, file: boolean) {
  const element = event.target instanceof Element ? event.target : undefined;
  const area = element?.closest<HTMLElement>("[data-reference-zone],[data-drop-shot-id]");
  const id = area?.dataset.referenceZone || area?.dataset.dropShotId || (file ? currentId.value : undefined);
  const shot = props.artifact.shots.find(item => item.id === id);
  if (!shot) return;
  let beforeId: string | null = null;
  const thumb = element?.closest<HTMLElement>("[data-reference-id]");
  if (!file && thumb && area?.contains(thumb)) {
    const index = shot.references.findIndex(item => item.id === thumb.dataset.referenceId);
    const rect = thumb.getBoundingClientRect();
    beforeId = event.clientX < rect.left + rect.width / 2 ? shot.references[index]?.id || null : shot.references[index + 1]?.id || null;
  }
  return { shotId: shot.id, beforeId };
}
function dragOver(event: DragEvent) {
  const file = event.dataTransfer?.types.includes("Files") || false;
  if (props.artifact.mode !== "storyboard" || !file) return;
  event.preventDefault();
  if (props.referenceBusy || referenceRequest.value || lightbox.value || choosingCanvas.value) { dropTarget.value = undefined; if (event.dataTransfer) event.dataTransfer.dropEffect = "none"; return; }
  dropTarget.value = findDropTarget(event, file);
  if (event.dataTransfer) event.dataTransfer.dropEffect = dropTarget.value ? file ? "copy" : "move" : "none";
}
function dragLeave(event: DragEvent) {
  if (event.relatedTarget instanceof Node && panel.value?.contains(event.relatedTarget)) return;
  const rect = panel.value?.getBoundingClientRect();
  if (!rect || event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dropTarget.value = undefined;
}
async function dropReference(event: DragEvent) {
  const file = event.dataTransfer?.types.includes("Files") || false;
  if (props.artifact.mode !== "storyboard" || !file) return;
  event.preventDefault(); event.stopPropagation();
  const target = findDropTarget(event, file);
  const data = event.dataTransfer;
  clearDrag();
  if (!target || !data || props.referenceBusy || referenceRequest.value || lightbox.value || choosingCanvas.value) return;
  try {
    await props.uploadReferences(target.shotId, [...data.files]);
  } catch (cause) { ElMessage.error(cause instanceof Error ? cause.message : "拖放失败"); }
}
async function goTo(id: string) {
  currentId.value = id;
  if (props.artifact.mode === "html") { htmlFrame.value?.goTo(id); return; }
  await nextTick();
  const target = [...(scroller.value?.querySelectorAll<HTMLElement>("[data-shot-id]") || [])].find(element => element.dataset.shotId === id);
  if (target && scroller.value) scroller.value.scrollTo({ top: scroller.value.scrollTop + target.getBoundingClientRect().top - scroller.value.getBoundingClientRect().top - 18, behavior: "instant" });
}
function step(direction: number) { const next = navigation.value[currentIndex.value + direction]; if (next) void goTo(next.id); }
function scrolling() {
  if (single.value || props.artifact.mode !== "storyboard" || !scroller.value) return;
  const limit = scroller.value.getBoundingClientRect().top + 100;
  const candidates = [...scroller.value.querySelectorAll<HTMLElement>("[data-shot-id]")];
  const active = candidates.filter(item => item.getBoundingClientRect().top <= limit).at(-1) || candidates[0];
  if (active?.dataset.shotId) currentId.value = active.dataset.shotId;
}
function addShot() {
  const shot = blankShot(`S${String(props.artifact.shots.length + 1).padStart(2, "0")}`);
  emit("change", { ...props.artifact, shots: [...props.artifact.shots, shot] }); currentId.value = shot.id;
}
function applyHtml() { emit("change", { ...props.artifact, title: draftTitle.value, html: draftHtml.value }); }
function savePageState(pageState: unknown) {
  const parsed = artifactSchema.safeParse({ ...props.artifact, pageState });
  if (parsed.success) emit("change", parsed.data);
}
async function nativeFullscreen() { try { if (!document.fullscreenElement) await panel.value?.requestFullscreen(); else await document.exitFullscreen(); } catch { ElMessage.info("当前浏览器未允许原生全屏，页面已保持应用全屏浏览"); } }
function keyboard(event: KeyboardEvent) {
  if (event.key === "Escape") {
    if (referenceRequest.value) { event.preventDefault(); event.stopPropagation(); if (!props.referenceBusy) referenceRequest.value = undefined; return; }
    if (lightbox.value || choosingCanvas.value) { event.preventDefault(); event.stopPropagation(); lightbox.value = undefined; choosingCanvas.value = false; }
    return;
  }
  if ((event.target as HTMLElement)?.closest("input,textarea,select,[contenteditable=true]")) return;
  if (event.key === "ArrowDown" && event.altKey) { event.preventDefault(); step(1); }
  if (event.key === "ArrowUp" && event.altKey) { event.preventDefault(); step(-1); }
}
onMounted(() => {
  if (props.initialId) void goTo(props.initialId);
  document.addEventListener("pointermove", trackReferencePointer, { capture: true, passive: false });
  document.addEventListener("pointerup", finishReferencePointer, true);
  document.addEventListener("pointercancel", clearDrag, true);
});
onBeforeUnmount(() => {
  clearDrag(); document.removeEventListener("pointermove", trackReferencePointer, true); document.removeEventListener("pointerup", finishReferencePointer, true); document.removeEventListener("pointercancel", clearDrag, true);
  if (document.fullscreenElement === panel.value) void document.exitFullscreen();
});
defineExpose({ goTo });
</script>

<style scoped lang="scss">
.artifactViewer {
  position: relative;
  display: flex; flex-direction: column; height: calc(100dvh - 32px); min-height: 0; color: #283449; background: #f2f4f8; font: 14px/1.6 system-ui; border-radius: 10px; overflow: hidden;
  &:fullscreen { height: 100dvh; width: 100vw; border-radius: 0; }
  button { cursor: pointer; font: inherit; &:focus-visible { outline: 2px solid #4e70dc; } &:disabled { opacity: .4; cursor: default; } }
  .toolbarButton { border: 1px solid #dce2ed; background: #fff; color: #34455d; border-radius: 6px; padding: 7px 12px; white-space: nowrap; }
  .viewerToolbar { flex-shrink: 0; display: flex; align-items: center; gap: 10px; padding: 14px 18px; background: white; border-bottom: 1px solid #e0e5ee; flex-wrap: wrap; }
  .viewerTitle { flex: 1; min-width: 140px; strong { font-size: 17px; } small { margin-left: 16px; color: #8690a0; } }
  .saveStatus { color: #8a95a5; font-size: 12px; &.failed { color: #c34949; } }
  .viewerBody { display: flex; min-height: 0; flex: 1; }
  .quickNavigation { width: 220px; flex-shrink: 0; display: flex; flex-direction: column; background: #fff; border-right: 1px solid #e0e5ee; }
  .navigationSearch { box-sizing: border-box; width: calc(100% - 24px); margin: 14px 12px; padding: 9px 10px; border: 1px solid #dce2ed; border-radius: 6px; color: #263142; background: white; }
  .navigationList { flex: 1; overflow: auto; padding: 0 10px; > button { display: flex; align-items: center; gap: 10px; width: 100%; padding: 9px; margin-bottom: 6px; border: 1px solid transparent; background: white; color: #4d5a6e; text-align: left; border-radius: 8px; &.active { border-color: #c9d5ff; background: #edf2ff; color: #345ad0; } .artifactImage { flex: 0 0 65px; width: 65px; height: 45px; min-height: 0; } span { overflow-wrap: anywhere; font-size: 12px; } small { display: block; color: #929bab; font-size: 11px; margin-top: 3px; } } }
  .navigationActions { display: flex; gap: 8px; padding: 12px; button { border: 1px solid #dce2ed; background: white; color: #42526b; border-radius: 6px; padding: 6px 9px; } }
  .viewerMain { flex: 1; min-width: 0; position: relative; overflow: auto; padding: 24px; &.htmlMode { padding: 0; display: flex; overflow: hidden; .htmlPreview { flex: 1; min-width: 0; } } }
  .documentEditor { display: flex; align-items: flex-end; gap: 16px; margin-bottom: 18px; label { flex: 1; } }
  label { font-size: 12px; color: #6b788d; display: block; input { display: block; box-sizing: border-box; width: 100%; margin-top: 5px; padding: 9px; border: 1px solid #dce2ed; background: white; border-radius: 6px; color: #263142; } }
  .htmlEditor { width: 40%; min-width: 280px; overflow: auto; padding: 18px; border-right: 1px solid #dce2ed; textarea { width: 100%; box-sizing: border-box; min-height: 50vh; margin: 14px 0; padding: 12px; border: 1px solid #dce2ed; border-radius: 7px; background: #172132; color: #e7eef9; font: 13px/1.7 Consolas,monospace; resize: vertical; } h3 { font-size: 14px; } p { font-size: 12px; color: #77859b; } }
  .htmlMedia { display: flex; gap: 12px; align-items: center; margin: 12px 0; .artifactImage { width: 80px; height: 55px; flex-shrink: 0; } span { min-width: 0; font-size: 12px; overflow-wrap: anywhere; } code { display: block; font-size: 11px; color: #7c88a0; } }
  .errorBanner { padding: 10px 18px; background: #fff0ed; color: #a33b2b; font-size: 12px; button { margin-left: 14px; } }
  .storyboardShot.dropActive { border-color: #5476df; box-shadow: 0 0 0 2px #5476df33; }
  .navigationList > button.dropActive { outline: 2px solid #5476df; outline-offset: -2px; }
  .referenceDropNotice { position: absolute; top: 84px; left: 50%; transform: translateX(-50%); max-width: calc(100% - 40px); padding: 14px 24px; border: 2px solid #5476df; border-radius: 10px; background: #f3f6ff; color: #3459ba; z-index: 7; pointer-events: none; box-shadow: 0 6px 24px #15233b22; small { display: block; text-align: center; font-size: 12px; } }
  .referenceNotice { position: absolute; bottom: 16px; right: 20px; z-index: 2; display: flex; align-items: center; gap: 14px; max-width: calc(100% - 40px); padding: 10px 14px; border: 1px solid #dce2ed; border-radius: 9px; background: white; box-shadow: 0 4px 22px #15233b22; font-size: 13px; }
  .emptyMessage { padding: 36px; text-align: center; color: #7b8799; }
  .imageLightbox { position: absolute; inset: 0; z-index: 4; background: #121b2ff2; display: flex; flex-direction: column; align-items: center; padding: 24px; gap: 12px; .toolbarButton { align-self: flex-end; } .artifactImage { flex: 1; min-height: 0; background: transparent; } p { margin: 0; color: white; } }
  .canvasPicker { position: absolute; inset: 0; z-index: 3; background: #15233b88; display: flex; align-items: center; justify-content: center; padding: 28px; }
  .canvasPickerBody { max-width: 950px; width: 100%; max-height: 85%; overflow: auto; padding: 24px; background: #fff; border-radius: 12px; header { display: flex; align-items: center; justify-content: space-between; } h2 { font-size: 18px; } }
  .canvasImageGrid { display: grid; grid-template-columns: repeat(auto-fill,minmax(180px,1fr)); gap: 14px; button { background: #f4f6fa; border: 1px solid #dce2ed; padding: 8px; border-radius: 8px; color: #34455d; text-align: left; .artifactImage { height: 120px; } span { display: block; margin-top: 8px; font-size: 12px; } } }
  @media(max-width:800px) { .quickNavigation { width: 155px; } .navigationList > button .artifactImage { display: none; } .viewerMain { padding: 12px; } .htmlEditor { width: 45%; min-width: 180px; } .saveStatus { display: none; } }
}
</style>

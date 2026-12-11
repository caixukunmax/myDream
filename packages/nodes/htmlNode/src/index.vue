<template>
  <nodeSkeleton v-bind="nodeProps" :topVisible="node.selected" :bottomVisible="false" :downloadUrl="downloadUrl" downloadName="artifact.json" @fullscreen="opened = true">
    <div class="htmlNodeContent nodrag nopan nowheel">
      <p v-if="error" class="nodeError" role="alert">{{ error }}</p>
      <template v-if="ready">
        <div class="artifactBadge">{{ artifact.mode === 'storyboard' ? '分镜表模板' : 'HTML页面' }}<span>{{ dirty ? '尚未保存' : '已保存' }}</span></div>
        <div v-if="cover" class="coverImage"><mediaImage :reference="cover" :files="workspaceFiles!" /></div>
        <h3>{{ artifact.title || 'HTML页面' }}</h3>
        <p v-if="artifact.mode === 'storyboard'">{{ artifact.shots.length }}镜 · {{ totalDuration }}秒 · {{ referenceCount }}张参考图</p>
        <p v-else>{{ artifact.html ? 'HTML · CSS · JavaScript' : '选择空白HTML页面或分镜表模板开始' }}</p>
        <div v-if="!artifact.html && !artifact.shots.length" class="nodeButtons"><el-button size="small" @click="setMode('html')">空白HTML</el-button><el-button size="small" @click="setMode('storyboard')">分镜表模板</el-button></div>
        <div class="nodeButtons"><el-button size="small" type="primary" @click="opened = true">打开</el-button><el-button size="small" @click="importInput?.click()">导入HTML/JSON</el-button></div>
      </template>
      <p v-else>正在读取HTML节点…</p>
      <el-button v-if="error" text size="small" @click="reload">重新读取磁盘</el-button>
      <input ref="importInput" type="file" accept=".html,.htm,.json,text/html,application/json" hidden @change="importFile">
      <input ref="imageInput" type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml,image/avif,image/bmp" multiple hidden @change="uploadImages">
    </div>
  </nodeSkeleton>
  <el-dialog v-model="opened" fullscreen appendToBody :showClose="false" :closeOnClickModal="false" class="htmlArtifactDialog" :beforeClose="closeViewer">
    <template #header><span class="srOnly">{{ artifact.title || 'HTML页面' }}</span></template>
    <artifactViewer v-if="opened && ready && workspaceFiles" ref="viewer" :artifact="artifact" :files="workspaceFiles" :dirty="dirty" :error="error" :canvasImages="canvasImages" :canvasMedia="canvasMedia" :initialId="data.lastArtifactItem" :referenceBusy="referenceBusy" :referenceNotice="referenceNotice" :canUndoReference="!!referenceUndo" :performReference="performReference" :uploadReferences="uploadReferences" :undoReference="undoReference" @change="changeArtifact" @upload="chooseImages" @reference="addReference" @close="closeViewer()" @export="exportHtml" @retry="retrySave" @reload="reload" @position="data.lastArtifactItem = $event" />
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import { useVueFlow } from "@vue-flow/core";
import { ElButton, ElDialog, ElMessage, ElMessageBox } from "element-plus";
import { IconCode } from "@tabler/icons-vue";
import { isNodeOutput, nodeSkeleton, nodeTools, useNode, z, type NodeHandle, type WorkspaceFiles } from "@toonflow/nodes-scaffold/runtime";
import { artifactSchema, artifactText, blankArtifact, imageMime, importStoryboard, referenceSchema, storyboardHtml, workspacePath, type Artifact, type MediaReference, type PromptMedia } from "./artifact";
import artifactViewer from "./artifactViewer.vue";
import mediaImage from "./mediaImage.vue";
import { applyReferenceAction, undoReferenceAction, type ReferenceAction, type ReferenceUndo } from "./referenceActions";

defineOptions({ inheritAttrs: false, icon: IconCode, handles: [
  { id: "in", type: "target", dataType: ["IMAGE", "STRING"], label: "图片或文本参考" },
  { id: "html", type: "source", dataType: "STRING", label: "HTML输出" },
  { id: "text", type: "source", dataType: "STRING", label: "正文输出" },
] satisfies NodeHandle[] });
const { node, nodeProps, outputs, files, nodeEvent } = useNode({ label: "HTML", outputs: { html: { dataType: "STRING", value: "" }, text: { dataType: "STRING", value: "" } } });
const flow = useVueFlow();
const data = computed(() => node.data as typeof node.data & { artifactPath?: string; artifactSnapshot?: unknown; lastArtifactItem?: string });
const artifact = shallowRef<Artifact>(blankArtifact());
const opened = ref(false);
const ready = ref(false);
const dirty = ref(false);
const error = ref("");
const referenceBusy = ref(false);
const referenceNotice = ref("");
const referenceUndo = shallowRef<ReferenceUndo>();
const downloadUrl = ref("");
const viewer = ref<InstanceType<typeof artifactViewer>>();
const importInput = ref<HTMLInputElement>();
const imageInput = ref<HTMLInputElement>();
let workspaceFiles: WorkspaceFiles | undefined;
let snapshot: Awaited<ReturnType<WorkspaceFiles["readTextSnapshot"]>> | undefined;
let saving = Promise.resolve();
let loading: Promise<void>;
let saveSequence = 0;
let uploadTarget: string | null = null;
const path = `assets/${node.id}/artifact.json`;
const cover = computed(() => artifact.value.mode === "storyboard" ? artifact.value.shots[0]?.references.find(item => item.id === artifact.value.shots[0]?.primaryRefId) : artifact.value.media[0]);
const referenceCount = computed(() => artifact.value.shots.reduce((total, shot) => total + shot.references.length, 0));
const totalDuration = computed(() => Number(artifact.value.shots.reduce((total, shot) => total + shot.duration, 0).toFixed(2)));
const canvasMedia = computed<PromptMedia[]>(() => flow.getNodes.value.flatMap(source => {
  if (source.id === node.id) return [];
  return Object.entries(source.data?.outputs || {}).flatMap<PromptMedia>(([handle, output]) => {
    if (!isNodeOutput(output) || (output.dataType !== "IMAGE" && output.dataType !== "VIDEO" && output.dataType !== "AUDIO")) return [];
    try { return [{ id: `${source.id}:${handle}`, label: String(source.data.label || source.id), path: workspacePath(output.value.url), mimeType: output.value.mimeType, kind: output.dataType === "IMAGE" ? "image" : output.dataType === "VIDEO" ? "video" : "audio" }]; }
    catch { return []; }
  });
}));
const canvasImages = computed<MediaReference[]>(() => flow.getNodes.value.flatMap(source => {
  if (source.id === node.id) return [];
  return Object.entries(source.data?.outputs || {}).flatMap(([handle, output]) => {
    if (!isNodeOutput(output) || output.dataType !== "IMAGE") return [];
    try { return [{ id: `${source.id}:${handle}`, label: String(source.data.label || source.id), purpose: "构图参考", path: output.value.url, mimeType: imageMime(output.value.url), sourceNodeId: source.id, sourceHandle: handle }]; }
    catch { return []; }
  });
}));

function message(cause: unknown) { return (cause as { response?: { data?: { message?: string } } })?.response?.data?.message || (cause instanceof Error ? cause.message : String(cause)); }
async function load() {
  ready.value = false;
  try {
    if (!node.id || /[\\/]/.test(node.id) || node.id === "." || node.id === "..") throw new Error("节点ID无效");
    if (data.value.artifactPath && data.value.artifactPath !== path) throw new Error("HTML节点文件路径无效");
    workspaceFiles = files.getWorkspaceFiles();
    if (!data.value.artifactPath) {
      const initial = data.value.artifactSnapshot ? artifactSchema.parse(data.value.artifactSnapshot) : blankArtifact(node.data.label || "HTML页面");
      for (const directory of ["assets", `assets/${node.id}`]) await workspaceFiles.mkdir(directory).catch(cause => { if ((cause as { response?: { data?: { data?: { code?: string } } } }).response?.data?.data?.code !== "EEXIST") throw cause; });
      await workspaceFiles.write(path, JSON.stringify(initial, null, 2), true).catch(cause => { if ((cause as { response?: { data?: { data?: { code?: string } } } }).response?.data?.data?.code !== "EEXIST") throw cause; });
    }
    snapshot = await workspaceFiles.readTextSnapshot(path);
    artifact.value = artifactSchema.parse(JSON.parse(snapshot.text));
    data.value.artifactPath = path;
    delete data.value.artifactSnapshot;
    if (!Object.hasOwn(outputs.value, "toJSON")) Object.defineProperty(outputs.value, "toJSON", { value: () => ({}) });
    error.value = ""; dirty.value = false; ready.value = true;
  } catch (cause) { error.value = message(cause); ElMessage.error(error.value); }
}
function save(value: Artifact) {
  if (!ready.value || !workspaceFiles || !snapshot) return Promise.reject(new Error("HTML节点尚未加载"));
  const checked = artifactSchema.parse(value);
  const text = JSON.stringify(checked, null, 2);
  artifact.value = checked; dirty.value = true;
  const sequence = ++saveSequence;
  saving = saving.catch(() => {}).then(async () => {
    if (text !== snapshot!.text) {
      const revision = await workspaceFiles!.writeTextSnapshot(path, text, snapshot!);
      snapshot = { ...snapshot!, revision, text };
    }
    if (sequence === saveSequence) { dirty.value = false; error.value = ""; }
  }).catch(cause => { error.value = message(cause); throw cause; });
  return saving;
}
async function changeArtifact(value: Artifact) { try { await save(value); } catch (cause) { ElMessage.error(message(cause)); } }
async function retrySave() { await changeArtifact(artifact.value); }
async function reload() {
  if (dirty.value && !await ElMessageBox.confirm("重新读取会放弃尚未保存的改动。继续读取磁盘内容？", "重新读取", { confirmButtonText: "重新读取", cancelButtonText: "取消" }).then(() => true, () => false)) return;
  await saving.catch(() => {}); loading = load(); await loading;
}
async function closeViewer(done?: () => void) {
  try { await saving; } catch { return; }
  if (done) done(); else opened.value = false;
}
async function setMode(mode: Artifact["mode"]) {
  await changeArtifact({ ...artifact.value, mode, title: mode === "storyboard" ? "分镜表" : "HTML页面" }); opened.value = true;
}
async function importFile(event: Event) {
  const input = event.target as HTMLInputElement; const file = input.files?.[0]; input.value = "";
  if (!file) return;
  try {
    if (file.size > 3_000_000) throw new Error("HTML或JSON文件不能超过3MB");
    const text = await file.text();
    const value = /\.json$/i.test(file.name) ? artifactSchema.parse(JSON.parse(text)) : { ...artifact.value, mode: "html" as const, title: file.name.replace(/\.html?$/i, ""), html: text };
    await save(value); opened.value = true;
  } catch (cause) { ElMessage.error(message(cause)); }
}
function chooseImages(shotId: string | null) { uploadTarget = shotId; imageInput.value?.click(); }
async function uploadImages(event: Event) {
  const input = event.target as HTMLInputElement; const selected = [...(input.files || [])]; input.value = "";
  if (!selected.length) return;
  try { await uploadReferences(uploadTarget, selected); } catch (cause) { ElMessage.error(message(cause)); }
}
async function commitReference(action: ReferenceAction) {
  await nextTick();
  const before = structuredClone(artifact.value);
  const result = applyReferenceAction(artifact.value, action);
  if (result.after === artifact.value) { ElMessage.info(result.label); return result.focusId; }
  referenceUndo.value = { label: result.label, before, after: structuredClone(result.after) };
  try { await save(result.after); }
  catch (cause) { referenceNotice.value = "操作尚未保存，可重试或撤销"; throw cause; }
  referenceNotice.value = result.label;
  return result.focusId;
}
async function performReference(action: ReferenceAction) {
  if (referenceBusy.value) throw new Error("参考图操作正在进行，请稍后再试");
  referenceBusy.value = true;
  try { return await commitReference(action); } finally { referenceBusy.value = false; }
}
async function uploadReferences(shotId: string | null, selected: File[]) {
  if (referenceBusy.value) throw new Error("参考图操作正在进行，请稍后再试");
  if (!selected.length) return;
  const target = shotId ? artifact.value.shots.find(shot => shot.id === shotId) : undefined;
  if (shotId && !target) throw new Error("目标镜头已变化，请重新选择");
  if ((target?.references.length ?? artifact.value.media.length) + selected.length > (shotId ? 100 : 1000)) throw new Error("参考图数量超过上限");
  const checked = selected.map(file => {
    const mimeType = imageMime(file.name);
    if (!file.size || file.size > 20 * 1024 * 1024) throw new Error("单张参考图须为非空图片且不超过20MB");
    if (file.name.length > 300) throw new Error("图片名称不能超过300字");
    return { file, mimeType };
  });
  referenceBusy.value = true;
  try {
    const references: MediaReference[] = [];
    const failures: string[] = [];
    for (const { file, mimeType } of checked) {
      try { references.push({ id: crypto.randomUUID(), label: file.name, purpose: "参考图", path: await files.uploadFile(file), mimeType }); }
      catch (cause) { failures.push(`${file.name}：${message(cause)}`); }
    }
    if (references.length) await commitReference({ type: "append", shotId, references, adoptFirst: true });
    if (failures.length) throw new Error(`${references.length ? `已保留成功添加的${references.length}张；` : ""}${failures.join("；")}`);
  } finally { referenceBusy.value = false; }
}
async function undoReference() {
  if (referenceBusy.value || !referenceUndo.value) return;
  referenceBusy.value = true;
  try {
    await nextTick();
    const undo = referenceUndo.value;
    await save(undoReferenceAction(artifact.value, undo));
    referenceUndo.value = undefined; referenceNotice.value = `已撤销：${undo.label}`;
  } finally { referenceBusy.value = false; }
}
async function appendReferences(shotId: string | null, references: MediaReference[]) {
  const current = artifact.value;
  if (shotId && !current.shots.some(shot => shot.id === shotId)) throw new Error("目标镜头已变化，请重新选择");
  await save(shotId ? { ...current, shots: current.shots.map(shot => shot.id === shotId ? { ...shot, references: [...shot.references, ...references] } : shot) } : { ...current, media: [...current.media, ...references] });
}
async function addReference(shotId: string | null, reference: MediaReference) {
  try { await performReference({ type: "append", shotId, references: [{ ...reference, id: crypto.randomUUID() }], adoptFirst: true }); }
  catch (cause) { ElMessage.error(message(cause)); }
}
async function exportHtml() {
  try {
    await saving;
    const current = artifact.value;
    const document = new DOMParser().parseFromString(current.mode === "html" ? current.html : storyboardHtml(current), "text/html");
    const references = [...current.media, ...current.shots.flatMap(shot => shot.references)];
    await Promise.all([...document.querySelectorAll<HTMLImageElement>("img[data-media-id]")].map(async image => {
      const reference = references.find(item => item.id === image.dataset.mediaId);
      if (!reference) throw new Error("导出图片引用缺失");
      const blob = new Blob([await workspaceFiles!.read(reference.path)], { type: reference.mimeType });
      image.src = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(reader.error); reader.readAsDataURL(blob); });
    }));
    const url = URL.createObjectURL(new Blob([`<!doctype html>${document.documentElement.outerHTML}`], { type: "text/html;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = "artifact.html"; link.click(); setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (cause) { ElMessage.error(message(cause)); }
}
watch(artifact, value => {
  outputs.value.html.value = value.mode === "html" ? value.html : storyboardHtml(value);
  outputs.value.text.value = artifactText(value);
  if (downloadUrl.value) URL.revokeObjectURL(downloadUrl.value);
  downloadUrl.value = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: "application/json;charset=utf-8" }));
}, { immediate: true });
onBeforeUnmount(() => { if (downloadUrl.value) URL.revokeObjectURL(downloadUrl.value); });
onMounted(() => { loading = load(); });
nodeEvent.on("save", async () => { await loading; await saving; if (!ready.value || error.value) throw new Error(error.value || "HTML节点尚未加载"); });
nodeEvent.on("copy", async () => { await saving; if (!ready.value) throw new Error("HTML节点尚未加载"); return { artifactPath: undefined, artifactSnapshot: JSON.parse(JSON.stringify(artifact.value)) }; });

async function ensureRevision(expectedRevision: string) {
  await loading; await saving;
  if (!ready.value || !snapshot) throw new Error("HTML节点尚未加载");
  if (snapshot.revision !== expectedRevision) throw new Error("HTML节点版本已变化，请重新读取后修改");
}
function result() { return { revision: snapshot!.revision, artifact: JSON.parse(JSON.stringify(artifact.value)) as Artifact }; }
nodeTools.register({ name: "getArtifact", description: "读取HTML节点的完整内容、模板数据、素材引用和文件版本；修改时须传入此版本", parameters: z.strictObject({}), async execute() { await loading; await saving; if (!ready.value) throw new Error("HTML节点尚未加载"); return result(); } });
nodeTools.register({ name: "setArtifact", description: "按已读版本更新HTML节点内容；保存前校验全部镜头及图片引用，不执行媒体生成", parameters: z.strictObject({ expectedRevision: z.string(), artifact: artifactSchema }), async execute(args) { await ensureRevision(args.expectedRevision); await save(args.artifact); return result(); } });
nodeTools.register({ name: "setHtml", description: "按已读版本保存自由HTML页面；保留已有模板数据和素材", parameters: z.strictObject({ expectedRevision: z.string(), html: z.string().max(2_000_000), title: z.string().max(500).optional() }), async execute(args) { await ensureRevision(args.expectedRevision); await save({ ...artifact.value, mode: "html", html: args.html, title: args.title ?? artifact.value.title }); return result(); } });
nodeTools.register({ name: "importStoryboard", description: "复制现有图文分镜到本节点的分镜表模板；原文本节点不变，图片按原路径引用，保留完整来源正文", parameters: z.strictObject({ expectedRevision: z.string(), text: z.string().max(2_000_000), sourcePath: z.string(), sourceNodeId: z.string() }), async execute(args) { await ensureRevision(args.expectedRevision); await save(importStoryboard(args.text, args.sourcePath, args.sourceNodeId)); return result(); } });
const shotPatchSchema = z.strictObject({ number: z.string().min(1).max(50).optional(), title: z.string().max(300).optional(), duration: z.number().min(0).max(86400).optional(), prompt: z.string().max(200000).optional(), camera: z.string().max(20000).optional(), action: z.string().max(50000).optional(), dialogue: z.string().max(50000).optional(), sound: z.string().max(20000).optional(), notes: z.string().max(50000).optional() });
nodeTools.register({ name: "patchShot", description: "按稳定镜头ID更新镜头提示词prompt或元数据；已有prompt时请直接修改整块prompt，旧分栏字段仅保留历史。不修改其他镜头或图片", parameters: z.strictObject({ expectedRevision: z.string(), shotId: z.string(), patch: shotPatchSchema }), async execute(args) {
  await ensureRevision(args.expectedRevision);
  const current = artifact.value.shots.find(shot => shot.id === args.shotId);
  if (!current) throw new Error("镜头不存在");
  if (current.prompt !== undefined && ["camera", "action", "dialogue", "sound", "notes"].some(key => key in args.patch)) throw new Error("本镜已使用整块提示词，请修改prompt；旧分栏字段仅保留历史");
  await save({ ...artifact.value, shots: artifact.value.shots.map(shot => shot.id === args.shotId ? { ...shot, ...args.patch } : shot) });
  return result();
} });
nodeTools.register({ name: "addReferences", description: "追加镜头或自由HTML页面的真实图片引用，不自动设置或替换主图", parameters: z.strictObject({ expectedRevision: z.string(), shotId: z.string().nullable(), references: z.array(referenceSchema).min(1).max(100) }), async execute(args) { await ensureRevision(args.expectedRevision); for (const reference of args.references) await workspaceFiles!.read(reference.path); await appendReferences(args.shotId, args.references); return result(); } });
nodeTools.register({ name: "setPrimaryReference", description: "按明确选择设置某镜主图，同步封面和左侧导航；保留其余参考图", parameters: z.strictObject({ expectedRevision: z.string(), shotId: z.string(), referenceId: z.string() }), async execute(args) { await ensureRevision(args.expectedRevision); const shot = artifact.value.shots.find(shot => shot.id === args.shotId); if (!shot?.references.some(reference => reference.id === args.referenceId)) throw new Error("目标参考图不属于本镜"); await save({ ...artifact.value, shots: artifact.value.shots.map(item => item.id === args.shotId ? { ...item, primaryRefId: args.referenceId } : item) }); return result(); } });
nodeTools.register({ name: "openArtifact", description: "全屏打开HTML节点并定位到指定镜头或导航项", parameters: z.strictObject({ itemId: z.string().optional() }), async execute({ itemId }) { if (!ready.value) throw new Error("HTML节点尚未加载"); if (itemId) data.value.lastArtifactItem = itemId; opened.value = true; await nextTick(); if (itemId) await viewer.value?.goTo(itemId); return { opened: true, itemId }; } });
</script>

<style scoped lang="scss">
.htmlNodeContent {
  width: 340px; min-height: 160px; padding: 14px; box-sizing: border-box; color: var(--el-text-color-primary);
  .artifactBadge { display: flex; justify-content: space-between; color: #6d7f9b; font-size: 11px; text-transform: uppercase; margin-bottom: 12px; span { color: #949daa; } }
  .coverImage { width: 100%; height: 168px; margin-bottom: 12px; }
  h3 { margin: 8px 0; font-size: 16px; overflow-wrap: anywhere; }
  p { font-size: 12px; color: var(--el-text-color-secondary); margin: 6px 0 14px; }
  .nodeButtons { display: flex; gap: 8px; margin-top: 12px; .el-button { margin: 0; } }
  .nodeError { color: var(--el-color-danger); white-space: pre-wrap; }
}
.srOnly { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
</style>

<style lang="scss">
.htmlArtifactDialog.el-dialog { padding: 16px; background: #f2f4f8; .el-dialog__header { padding: 0; margin: 0; } .el-dialog__body { padding: 0; } }
</style>

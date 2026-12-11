<template>
  <div class="referenceDialog" role="presentation" @click.self="!busy && emit('close')">
    <form ref="body" class="referenceDialogBody" role="dialog" aria-modal="true" :aria-label="mode === 'create' ? '根据参考图新建分镜' : '移动参考图'" @submit.prevent="submit" @keydown.tab="trapFocus" @keydown.esc.stop.prevent="!busy && emit('close')">
      <header><h2>{{ mode === 'create' ? '根据参考图新建分镜' : '移动参考图' }}</h2><button type="button" :disabled="busy" aria-label="关闭参考图操作窗口" @click="emit('close')">关闭</button></header>
      <template v-if="source && reference">
        <div class="sourcePreview"><mediaImage :reference="reference" :files="files" /><span>{{ reference.label }}<small>来自 {{ source.number }} · {{ source.title }}</small></span></div>
        <template v-if="mode === 'create'">
          <div class="shortFields"><label>镜号<input v-model="number" required maxlength="50"></label><label>镜头名称<input v-model="title" maxlength="300"></label></div>
          <label>插入位置<select v-model="afterId"><option value="">最前面</option><option v-for="shot in artifact.shots" :key="shot.id" :value="shot.id">{{ shot.number }} · {{ shot.title }} 之后</option></select></label>
          <label>时长（秒，可选）<input v-model.number="duration" type="number" min="0" max="86400" step="0.1"></label>
          <label>提示词（可选）<textarea v-model="prompt" rows="4" maxlength="200000" /></label>
          <label class="keepSource"><input v-model="keepSource" type="checkbox">原镜保留这张参考图</label>
        </template>
        <template v-else>
          <input v-model="search" class="targetSearch" aria-label="搜索目标镜头" placeholder="搜索镜号或名称">
          <div class="targetList" role="listbox" aria-label="目标镜头"><button v-for="shot in targets" :key="shot.id" type="button" role="option" :aria-selected="targetId === shot.id" :class="{ selected: targetId === shot.id }" @click="targetId = shot.id"><mediaImage v-if="thumbnail(shot)" :reference="thumbnail(shot)!" :files="files" /><span>{{ shot.number }} · {{ shot.title }}</span></button><p v-if="!targets.length">没有匹配的目标镜头</p></div>
        </template>
        <p v-if="error" class="operationError" role="alert">{{ error }}</p>
        <footer><button type="button" :disabled="busy" @click="emit('close')">取消</button><button type="submit" class="confirmButton" :disabled="busy || (mode === 'move' && !targetId)">{{ busy ? '正在保存…' : mode === 'create' ? '创建分镜' : '移动' }}</button></footer>
      </template>
      <p v-else role="alert">来源分镜或参考图已变化，请关闭后重新选择。</p>
    </form>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from "vue";
import type { WorkspaceFiles } from "@toonflow/nodes-scaffold/runtime";
import type { Artifact, Shot } from "./artifact";
import { suggestShotNumber, type ReferenceAction } from "./referenceActions";
import mediaImage from "./mediaImage.vue";
const props = defineProps<{ artifact: Artifact; files: WorkspaceFiles; mode: "create" | "move"; shotId: string; referenceId: string; busy: boolean; perform: (action: ReferenceAction) => Promise<string | undefined> }>();
const emit = defineEmits<{ close: []; created: [id: string] }>();
const source = computed(() => props.artifact.shots.find(shot => shot.id === props.shotId));
const reference = computed(() => source.value?.references.find(item => item.id === props.referenceId));
const number = ref(suggestShotNumber(props.artifact, source.value?.number || "S01"));
const title = ref(reference.value?.label || "");
const afterId = ref(props.shotId);
const duration = ref<number | "">(0);
const prompt = ref("");
const keepSource = ref(true);
const search = ref("");
const targetId = ref("");
const error = ref("");
const body = ref<HTMLElement>();
const targets = computed(() => props.artifact.shots.filter(shot => shot.id !== props.shotId && `${shot.number} ${shot.title}`.toLocaleLowerCase().includes(search.value.trim().toLocaleLowerCase())));
function thumbnail(shot: Shot) { return shot.references.find(item => item.id === shot.primaryRefId) || shot.references[0]; }
async function submit() {
  if (props.busy) return;
  error.value = "";
  try {
    const base = { shotId: props.shotId, referenceId: props.referenceId };
    const id = await props.perform(props.mode === "create"
      ? { ...base, type: "create", number: number.value, title: title.value, duration: Number(duration.value || 0), prompt: prompt.value, afterId: afterId.value || null, keepSource: keepSource.value }
      : { ...base, type: "move", targetId: targetId.value });
    if (id) emit("created", id);
    emit("close");
  } catch (cause) { error.value = cause instanceof Error ? cause.message : "操作失败"; }
}
function trapFocus(event: KeyboardEvent) {
  const controls = [...(body.value?.querySelectorAll<HTMLElement>("button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled)") || [])];
  if (event.shiftKey && document.activeElement === controls[0]) { event.preventDefault(); controls.at(-1)?.focus(); }
  else if (!event.shiftKey && document.activeElement === controls.at(-1)) { event.preventDefault(); controls[0]?.focus(); }
}
onMounted(async () => { await nextTick(); body.value?.querySelector<HTMLInputElement>("input:not([type=checkbox])")?.focus({ preventScroll: true }); });
</script>

<style scoped lang="scss">
.referenceDialog { position: absolute; inset: 0; z-index: 6; background: #14213d70; display: flex; align-items: center; justify-content: center; padding: 24px;
  .referenceDialogBody { width: 540px; max-width: 100%; max-height: 90%; overflow: auto; box-sizing: border-box; padding: 22px; border-radius: 12px; background: white; color: #263142; font: 14px/1.6 system-ui;
    header,footer { display: flex; align-items: center; justify-content: space-between; gap: 12px; } h2 { margin: 0; font-size: 18px; } footer { justify-content: flex-end; padding-top: 16px; }
    button { border: 1px solid #dce2ed; border-radius: 6px; padding: 7px 12px; background: white; color: #34455d; font: inherit; cursor: pointer; &:disabled { opacity: .45; cursor: default; } &.confirmButton { background: #4368db; color: white; border-color: #4368db; } }
    .sourcePreview { display: flex; align-items: center; gap: 14px; margin: 18px 0; .artifactImage { width: 145px; height: 85px; flex-shrink: 0; } span { overflow-wrap: anywhere; } small { display: block; color: #8490a2; font-size: 12px; } }
    label { display: block; margin: 12px 0; color: #6b788d; font-size: 12px; }
    input:not([type=checkbox]),select,textarea { display: block; width: 100%; box-sizing: border-box; padding: 8px 10px; margin-top: 5px; border: 1px solid #d9e0eb; border-radius: 6px; background: white; color: #263142; font: 14px/1.6 system-ui; } textarea { resize: vertical; }
    .shortFields { display: grid; grid-template-columns: 1fr 2fr; gap: 12px; } .keepSource { display: flex; align-items: center; gap: 7px; }
    .targetList { max-height: 280px; overflow: auto; margin-top: 12px; button { display: flex; align-items: center; gap: 12px; width: 100%; text-align: left; margin-bottom: 5px; &.selected { border-color: #5476df; background: #edf2ff; } .artifactImage { width: 70px; height: 45px; min-height: 0; flex-shrink: 0; } } p { color: #8792a4; } }
    .operationError { color: #af3d3d; font-size: 12px; }
  }
}
</style>

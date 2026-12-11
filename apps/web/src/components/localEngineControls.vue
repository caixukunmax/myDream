<template>
  <el-popover v-model:visible="panelVisible" trigger="click" placement="bottom-start" width="min(320px, calc(100vw - 32px))" :showArrow="false" popperClass="localEnginePopover">
    <template #reference>
      <button class="engineEntry" :class="{ compact }" type="button" aria-label="本地引擎" :title="`本地引擎 · ${onlineCount} 个在线`">
        <span class="entryIcon"><icon-cpu :size="18" /><i :class="{ online: onlineCount > 0, busy: snapshot?.engines.some(engine => engine.busy) }" /></span>
        <span v-if="!compact">本地引擎</span>
        <icon-chevron-down v-if="!compact" :size="13" />
      </button>
    </template>
    <section class="enginePanel" aria-label="本地引擎管理">
      <header><strong>本地引擎</strong><el-button text size="small" :icon="IconRefresh" :loading="refreshing" title="刷新状态" aria-label="刷新本地引擎" @click="refresh" /></header>
      <div v-if="snapshot" class="resources">
        <div class="resourceMeter">
          <div class="resourceRow"><span>内存</span><span>{{ bytes(snapshot.memory.total - snapshot.memory.free, false) }} / {{ bytes(snapshot.memory.total) }}</span></div>
          <el-progress :percentage="Math.round((1 - snapshot.memory.free / snapshot.memory.total) * 100)" :showText="false" :strokeWidth="3" />
        </div>
        <div v-for="gpu in snapshot.engines.flatMap(engine => engine.gpus)" :key="gpu.name" class="resourceMeter" :title="gpu.name">
          <div class="resourceRow"><span>显存</span><span>{{ bytes(gpu.total - gpu.free, false) }} / {{ bytes(gpu.total) }}</span></div>
          <el-progress :percentage="gpu.total ? Math.min(100, Math.round((1 - gpu.free / gpu.total) * 100)) : 0" :showText="false" :strokeWidth="3" />
        </div>
      </div>
      <article v-for="engine in snapshot?.engines ?? []" :key="engine.engineId" class="engineCard">
        <div class="engineHeading">
          <span class="engineMark"><component :is="engine.engineId === 'comfy' ? IconPhotoVideo : IconWaveSine" :size="16" /></span>
          <strong :title="engine.engineId === 'comfy' ? 'MOSS · Qwen Image Edit · H3 视频' : '音色设计 · 参考音色合成'">{{ engine.engineId === 'comfy' ? 'ComfyUI' : 'Drama3' }}</strong>
          <span class="engineState" :class="{ online: engine.up, busy: engine.busy }">{{ phaseLabel[engine.phase] ?? engine.phase }}</span>
          <div class="engineActions">
            <a v-if="engine.enabled" :href="engine.baseUrl" target="_blank" rel="noopener noreferrer" :aria-label="`打开 ${engine.engineId === 'comfy' ? 'ComfyUI' : 'Drama3'} 界面`" title="打开引擎界面"><icon-external-link :size="14" /></a>
            <el-button v-if="engine.up" text size="small" :icon="IconDatabaseOff" :disabled="!!working || engine.busy || !!engine.pending" :aria-label="`释放 ${engine.engineId === 'comfy' ? 'ComfyUI' : 'Drama3'} 模型`" title="释放模型" @click="operate(engine.engineId, 'release')" />
            <el-button text size="small" :icon="IconPower" :loading="working === engine.engineId" :disabled="!engine.enabled || !engine.canManage || !!working || engine.busy || !!engine.pending || ['starting', 'stopping'].includes(engine.phase)" :aria-label="`${engine.up ? '关闭' : '启动'} ${engine.engineId === 'comfy' ? 'ComfyUI' : 'Drama3'} 服务`" :title="engine.up ? '关闭服务' : '启动服务'" @click="operate(engine.engineId, engine.up ? 'stop' : 'start')" />
          </div>
        </div>
        <p v-if="engine.up" class="queueSummary">运行 {{ engine.running }} · 排队 {{ engine.queued }}<span v-if="engine.pending"> · 本项目 {{ engine.pending }}</span></p>
        <p v-if="engine.resourcePolicy?.message" :class="engine.resourcePolicy.released ? 'engineHint' : 'engineError'">{{ engine.resourcePolicy.message }}</p>
        <p v-if="engine.message && engine.enabled" class="engineError">{{ engine.message }}</p>
      </article>
      <div v-if="snapshot?.queue.length" class="localQueue"><span class="sectionCaption">本项目队列</span><div v-for="task in snapshot.queue" :key="task.id"><span>{{ task.label }}</span><span>{{ task.phase === 'running' ? '执行中' : '排队中' }}</span></div></div>
      <p v-if="error" class="engineError" role="alert">{{ error }}</p>
      <el-button v-if="showTasks" text :icon="IconClipboardList" @click="openTasks">项目任务</el-button>
      <footer><span>共用显卡 · 依次执行</span><el-button text size="small" :icon="IconSettings" :disabled="!snapshot" @click="openSettings">连接设置</el-button></footer>
    </section>
  </el-popover>
  <el-dialog v-model="settingsVisible" title="本地引擎" width="min(600px, calc(100vw - 32px))" alignCenter appendToBody :closeOnClickModal="!saving">
    <div v-if="draft" class="engineSettings">
      <p class="settingsHint">连接独立安装的引擎，生成结果保存到当前项目。</p>
      <section v-for="id in engineIds" :key="id" class="connectionCard">
        <header><strong>{{ id === 'comfy' ? 'ComfyUI' : 'Drama3 Studio' }}</strong><el-switch v-model="draft[id].enabled" :aria-label="`启用 ${id === 'comfy' ? 'ComfyUI' : 'Drama3'}`" /></header>
        <el-form labelPosition="top" size="small" :disabled="saving">
          <el-form-item label="服务地址"><el-input v-model="draft[id].baseUrl" :aria-label="`${id} 服务地址`" :placeholder="id === 'comfy' ? 'http://127.0.0.1:8188' : 'http://127.0.0.1:8879'" /></el-form-item>
          <el-form-item label="独立安装目录"><el-input v-model="draft[id].installDir" :aria-label="`${id} 安装目录`" :placeholder="id === 'comfy' ? '包含 python_embeded 和 ComfyUI 的目录' : '包含 runtime、tools 和 ui_data 的目录'" /></el-form-item>
        </el-form>
        <p class="settingsHint">{{ id === 'comfy' ? '工作流需要班长 ComfyUI 的对应节点和模型。' : '安装目录用于服务启停及读取生成的音频原件。' }}</p>
      </section>
      <div class="releaseSetting"><div><strong>空闲时释放模型</strong><p>连续空闲 60 秒后释放显存，服务保持运行。</p></div><el-switch v-model="draft.autoRelease" aria-label="空闲时释放模型" :disabled="saving" /></div>
      <p v-if="settingsError" class="engineError" role="alert">{{ settingsError }}</p>
    </div>
    <template #footer><el-button :disabled="saving" @click="settingsVisible = false">取消</el-button><el-button type="primary" :loading="saving" @click="save">保存连接</el-button></template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from "vue";
import { ElButton, ElDialog, ElForm, ElFormItem, ElInput, ElPopover, ElProgress, ElSwitch } from "element-plus";
import { IconCpu, IconChevronDown, IconClipboardList, IconDatabaseOff, IconExternalLink, IconPhotoVideo, IconPower, IconRefresh, IconSettings, IconWaveSine } from "@tabler/icons-vue";
import type { LocalEnginesStatus } from "@toonflow/server/localEngines";
import http from "@/lib/http";
import { invalidateNodeModels } from "@toonflow/nodes-scaffold/nodeAi";

defineProps<{ compact?: boolean; showTasks?: boolean }>();
const emit = defineEmits<{ openTasks: [] }>();
type Snapshot = LocalEnginesStatus;
const engineIds = ["comfy", "drama3"] as const;
const snapshot = shallowRef<Snapshot>();
const draft = ref<Snapshot["config"]>();
const panelVisible = ref(false);
const settingsVisible = ref(false);
const refreshing = ref(false);
const saving = ref(false);
const working = ref("");
const error = ref("");
const settingsError = ref("");
let revision = "";
const controller = new AbortController();
let timer: ReturnType<typeof setInterval>;
const onlineCount = computed(() => snapshot.value?.engines.filter(engine => engine.up).length ?? 0);
const phaseLabel: Record<string, string> = { disabled: "未启用", offline: "离线", online: "在线", busy: "忙碌", starting: "启动中", stopping: "关闭中" };
function bytes(value: number, unit = true) { return `${(value / 1024 ** 3).toFixed(1)}${unit ? ' GB' : ''}`; }
async function refresh() {
  if (refreshing.value || controller.signal.aborted) return;
  refreshing.value = true;
  try { snapshot.value = await http<Snapshot>({ method: "GET", url: "/api/localEngines/status", signal: controller.signal }); error.value = ""; }
  catch (cause) { if (!controller.signal.aborted) error.value = cause instanceof Error ? cause.message : "读取引擎状态失败"; }
  finally { refreshing.value = false; }
}
function openTasks() {
  panelVisible.value = false;
  emit("openTasks");
}
function openSettings() {
  if (!snapshot.value) return;
  draft.value = structuredClone(snapshot.value.config);
  revision = snapshot.value.revision;
  settingsError.value = "";
  panelVisible.value = false;
  settingsVisible.value = true;
}
async function save() {
  if (!draft.value || saving.value) return;
  saving.value = true;
  try {
    snapshot.value = await http<Snapshot>({ method: "PUT", url: "/api/localEngines/config", data: { config: draft.value, expectedRevision: revision }, signal: controller.signal });
    invalidateNodeModels("media");
    settingsVisible.value = false;
  } catch (cause) { settingsError.value = cause instanceof Error ? cause.message : "保存连接失败"; }
  finally { saving.value = false; }
}
async function operate(engineId: typeof engineIds[number], action: "start" | "stop" | "release") {
  if (working.value) return;
  working.value = engineId;
  try { snapshot.value = await http<Snapshot>({ method: "POST", url: "/api/localEngines/operate", data: { engineId, action }, timeout: 45000, signal: controller.signal }); error.value = ""; }
  catch (cause) { error.value = cause instanceof Error ? cause.message : "引擎操作失败"; }
  finally { working.value = ""; }
}
onMounted(() => { void refresh(); timer = setInterval(() => { if (!document.hidden) void refresh(); }, 5000); });
onBeforeUnmount(() => { clearInterval(timer); controller.abort(); });
</script>

<style scoped lang="scss">
.engineEntry {
  display: flex; align-items: center; justify-content: flex-start; gap: 8px;
  height: 32px; padding: 4px 8px; border: 0; border-radius: 6px;
  background: transparent; color: var(--el-text-color-regular); font: inherit; font-size: 13px; cursor: pointer;
  &:hover { background: var(--el-fill-color-light); color: var(--el-text-color-primary); }
  &.compact { width: 28px; height: 28px; padding: 0; justify-content: center; }
  .entryIcon { position: relative; display: flex;
    i { position: absolute; right: -2px; bottom: -1px; width: 5px; height: 5px; border: 1px solid var(--el-bg-color); border-radius: 50%; background: var(--el-text-color-disabled);
      &.online { background: var(--el-color-success); } &.busy { background: var(--el-color-warning); }
    }
  }
}
.enginePanel {
  display: grid; gap: 8px; color: var(--el-text-color-primary);
  header, footer { display: flex; align-items: center; justify-content: space-between; }
  header strong { font-size: 13px; }
  header .el-button { width: 24px; height: 24px; padding: 0; }
  .resources { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; padding: 2px 0 4px;
    .resourceMeter { display: grid; gap: 5px; min-width: 0; }
    .resourceRow { display: flex; justify-content: space-between; gap: 4px; color: var(--el-text-color-secondary); font-size: 10px; white-space: nowrap; }
  }
  .engineCard { padding: 4px 0 10px; border-bottom: 1px solid var(--el-border-color-lighter);
    &:last-of-type { padding-bottom: 2px; border-bottom: 0; }
    .engineHeading { display: flex; align-items: center; gap: 6px; min-height: 24px; font-size: 12px; }
    .engineMark { display: flex; color: var(--el-text-color-secondary); }
    .engineState { color: var(--el-text-color-secondary); font-size: 10px;
      &.online { color: var(--el-color-success); } &.busy { color: var(--el-color-warning); }
    }
    .engineHint, .queueSummary { margin: 3px 0 0 22px; color: var(--el-text-color-secondary); font-size: 10px; }
    .engineActions { display: flex; align-items: center; gap: 2px; margin-left: auto;
      a, .el-button { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; margin: 0; padding: 0; color: var(--el-text-color-secondary); text-decoration: none; }
      a { border-radius: 4px; &:hover { color: var(--el-text-color-primary); background: var(--el-fill-color-light); } }
    }
  }
  .localQueue { font-size: 11px; color: var(--el-text-color-secondary);
    .sectionCaption { display: block; margin-bottom: 8px; } div { display: flex; justify-content: space-between; padding: 4px 0; }
  }
  footer { border-top: 1px solid var(--el-border-color-lighter); padding-top: 6px; font-size: 10px; color: var(--el-text-color-secondary);
    .el-button { height: 24px; padding: 2px 0 2px 6px; font-size: 11px; }
  }
}
.engineError { margin: 6px 0 0; color: var(--el-color-danger); font-size: 12px; overflow-wrap: anywhere; }
.engineSettings { display: grid; gap: 14px;
  .settingsHint { margin: 0; color: var(--el-text-color-secondary); font-size: 12px; }
  .connectionCard { padding: 16px; border: 1px solid var(--el-border-color-lighter); border-radius: 8px;
    header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
    .el-form-item { margin-bottom: 12px; }
  }
  .releaseSetting { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 4px;
    strong { font-size: 13px; } p { margin: 6px 0 0; color: var(--el-text-color-secondary); font-size: 12px; }
  }
}
</style>

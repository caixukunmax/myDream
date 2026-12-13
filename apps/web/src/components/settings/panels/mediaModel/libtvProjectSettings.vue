<template>
  <section class="projectBinding" aria-label="LibTV 项目绑定">
    <div class="bindingRow">
      <strong>云端项目</strong>
      <template v-if="workspace.project">
        <el-tag v-if="binding" size="small" type="info" effect="plain">{{ binding.manual ? "手动指定" : "自动绑定" }}</el-tag>
        <span class="localName" :title="workspace.project.name">{{ workspace.project.name }}</span>
        <el-button size="small" text :loading="loading" :disabled="saving" @click="load">刷新</el-button>
      </template>
    </div>
    <p v-if="!directory">打开本地项目后可查看或手动指定绑定。首次生成时默认自动创建云端项目。</p>
    <template v-else-if="binding">
      <p v-if="binding.pending">正在创建云端项目…</p>
      <p v-else-if="binding.manual">当前项目使用 {{ binding.manual }}</p>
      <p v-else-if="binding.auto">{{ binding.name }} · {{ binding.auto }}</p>
      <p v-else>首次生成时自动创建「{{ binding.name }}」，之后图片、视频和音频共用该项目。</p>
      <details v-if="!binding.pending">
        <summary>手动指定已有项目</summary>
        <div class="bindingRow">
          <el-input v-model.trim="input" size="small" placeholder="LibTV 项目 ID 或包含 projectId 的画布链接" aria-label="MCP 目标项目" clearable :disabled="saving || loading" />
          <el-button size="small" :disabled="loading || !input || input === binding.manual" :loading="saving" @click="save(input)">保存项目</el-button>
          <el-button v-if="binding.manual" size="small" :disabled="saving || loading" @click="save('')">恢复自动</el-button>
        </div>
        <el-button v-if="legacy && !binding.manual" text size="small" :disabled="saving || loading" @click="input = legacy">填入原全局项目 ID</el-button>
        <p>仅对当前本地项目生效。恢复自动会复用此前自动创建的项目，保留手动指定的云端画布。</p>
      </details>
    </template>
    <el-alert v-if="error" type="error" :title="error" :closable="false" />
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { ElMessage } from "element-plus";
import { settings } from "@/stores/settings";
import { useWorkspaceStore } from "@/stores/workspace";
import { projectId } from "@/lib/libtvSession";
import http from "@/lib/http";

type Binding = { manual: string; auto: string; name: string; pending: boolean };
const workspace = useWorkspaceStore();
const directory = computed(() => workspace.project?.directory ?? "");
const legacy = computed(() => String(settings.value.libtvMcpProjectId ?? ""));
const binding = ref<Binding>();
const input = ref("");
const error = ref("");
const saving = ref(false);
const loading = ref(false);
let sequence = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

watch(directory, () => {
  binding.value = undefined;
  input.value = "";
  saving.value = false;
  void load();
}, { immediate: true });
onBeforeUnmount(() => { sequence++; clearTimeout(timer); });

async function load() {
  clearTimeout(timer);
  const current = ++sequence;
  error.value = "";
  if (!directory.value) return;
  loading.value = true;
  try {
    const result = await http<Binding>({ method: "GET", url: "/api/libtv/mcp/project", params: { directory: directory.value } });
    if (current !== sequence) return;
    binding.value = result;
    input.value = result.manual;
    if (result.pending) timer = setTimeout(load, 2000);
  } catch (cause) {
    if (current === sequence) error.value = cause instanceof Error ? cause.message : "读取项目绑定失败";
  } finally { if (current === sequence) loading.value = false; }
}

async function save(value: string) {
  if (saving.value || loading.value || !directory.value || !binding.value) return;
  const current = ++sequence;
  saving.value = true;
  error.value = "";
  try {
    const data = { directory: directory.value, project: value ? projectId(value) : "", expected: binding.value.manual };
    const result = await http<Binding>({ method: "PUT", url: "/api/libtv/mcp/saveProject", data });
    if (current !== sequence) return;
    binding.value = result;
    input.value = result.manual;
    ElMessage.success(value ? "已为当前项目保存 LibTV 目标" : "已恢复自动绑定");
  } catch (cause) {
    if (current === sequence) error.value = cause instanceof Error ? cause.message : "保存项目绑定失败";
  } finally { if (current === sequence) saving.value = false; }
}
</script>

<style scoped lang="scss">
.projectBinding {
  border-top: 1px solid var(--el-border-color-lighter);
  margin-top: 14px;
  padding-top: 12px;
  .bindingRow {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    strong { font-size: 13px; color: var(--el-text-color-regular); }
    .localName { flex: 1; min-width: 60px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    .el-input { flex: 1; min-width: 160px; }
    .el-button { margin: 0; }
  }
  p { margin: 8px 0; overflow-wrap: anywhere; }
  details {
    summary { cursor: pointer; color: var(--el-text-color-regular); }
    .bindingRow { margin-top: 8px; }
  }
  .el-alert { margin-top: 8px; }
}
</style>

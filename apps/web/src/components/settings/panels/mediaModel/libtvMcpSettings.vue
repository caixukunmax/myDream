<template>
  <section class="mcpPanel" aria-label="LibTV MCP 视频渠道">
    <div class="line">
      <el-tag :type="status?.authorized ? 'success' : 'info'" size="small" effect="plain">
        {{ status?.pending ? "等待浏览器确认" : status?.authorized ? "已登录" : "未登录" }}
      </el-tag>
      <el-popconfirm v-if="!status?.pending && !status?.authorized" title="打开 LibTV 官方页面，授权 myDream 访问账号、项目、素材和生成任务？" width="280" confirmButtonText="打开授权页" cancelButtonText="取消" @confirm="authorize">
        <template #reference><el-button size="small" :loading="busy === 'authorize'" :disabled="!!busy">登录 LibTV</el-button></template>
      </el-popconfirm>
      <a v-if="status?.pending && status.url" :href="status.url" target="_blank" rel="noopener noreferrer">重新打开授权页</a>
      <el-button v-if="status?.pending" size="small" :disabled="!!busy" @click="cancel">取消登录</el-button>
      <el-button v-else size="small" :loading="busy === 'sync'" :disabled="!!busy" @click="sync">同步视频模型</el-button>
      <el-popconfirm v-if="status?.authorized || error" title="退出本机的 LibTV MCP 登录？保留模型目录和目标项目，不影响浏览器、CLI 或已提交的云端任务。" width="290" confirmButtonText="退出登录" cancelButtonText="取消" @confirm="disconnect">
        <template #reference><el-button size="small" text :disabled="!!busy">退出登录</el-button></template>
      </el-popconfirm>
    </div>
    <p>myDream 会在本机保持登录。需要重新登录时，浏览器会打开 LibTV 授权页。授权后自动继续刚才的操作，生成视频会发送提示词和所选素材，可能消耗积分。</p>
    <div class="line">
      <el-input v-model.trim="project" size="small" placeholder="LibTV 目标项目 ID 或画布链接" aria-label="MCP 视频目标项目" clearable :disabled="!!busy" />
      <el-button size="small" :disabled="!!busy || project === saved" :loading="busy === 'save'" @click="save">保存项目</el-button>
    </div>
    <p v-if="notice">{{ notice }}</p>
    <el-alert v-if="error || status?.error" type="error" :title="error || status?.error" :closable="false" />
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { invalidateNodeModels } from "@toonflow/nodes-scaffold/nodeAi";
import { saveSettings, settings } from "@/stores/settings";
import { cancelLibTvLogin, libtvRevision, logoutLibTv, prepareLibTv, projectId, readLibTvStatus, type LibTvStatus } from "@/lib/libtvSession";

const status = ref<LibTvStatus>();
const saved = computed(() => String(settings.value.libtvMcpProjectId ?? ""));
const project = ref(saved.value);
const busy = ref("");
const error = ref("");
const notice = ref("");
let timer: ReturnType<typeof setTimeout> | undefined;
let disposed = false;
let requestId = 0;

onMounted(refresh);
watch(libtvRevision, refresh);
watch(saved, value => { project.value = value; });
onBeforeUnmount(() => { disposed = true; clearTimeout(timer); });
async function refresh() {
  clearTimeout(timer);
  const id = ++requestId;
  try {
    const next = await readLibTvStatus();
    if (id !== requestId || disposed) return;
    status.value = next;
    if (next.pending) timer = setTimeout(refresh, 1800);
  } catch (cause) { report(cause); }
}
function report(cause: unknown) { error.value = cause instanceof Error ? cause.message : "LibTV MCP 操作失败"; }
async function action(name: string, run: () => Promise<void>) {
  if (busy.value) return;
  busy.value = name;
  error.value = notice.value = "";
  try { await run(); }
  catch (cause) { report(cause); }
  finally { busy.value = ""; }
}
function authorize() {
  return action("authorize", async () => {
    if (await prepareLibTv("login")) notice.value = "已登录，可同步视频模型。";
  });
}
function cancel() {
  const attempt = status.value?.attempt;
  if (attempt) return action("cancel", () => cancelLibTvLogin(attempt));
}
function disconnect() {
  return action("disconnect", async () => {
    await logoutLibTv();
    notice.value = "已退出登录，下次请求 LibTV 模型时会重新授权。";
  });
}
function save() {
  return action("save", async () => {
    const id = project.value ? projectId(project.value) : "";
    await saveSettings(() => ({ libtvMcpProjectId: id }));
    project.value = id;
    invalidateNodeModels("media");
    notice.value = id ? "已保存目标项目" : "已清除目标项目";
  });
}
function sync() {
  return action("sync", async () => {
    const result = (await prepareLibTv("sync"))?.result;
    if (!result) return;
    notice.value = `已同步 ${result.count} 个视频模型，未适配 ${result.skipped} 个。`;
  });
}
</script>

<style scoped lang="scss">
.mcpPanel {
  border-top: 1px solid var(--el-border-color-lighter);
  margin-top: 14px;
  padding-top: 14px;
  font-size: 12px;
  line-height: 1.65;
  color: var(--el-text-color-secondary);
  .line { display: flex; align-items: center; gap: 10px; }
  .line a { color: var(--el-color-primary); }
  p { margin: 10px 0; }
  .el-alert { margin-top: 10px; }
}
</style>

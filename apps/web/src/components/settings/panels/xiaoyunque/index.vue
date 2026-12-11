<template>
  <div class="xyqSettings" v-loading="loading">
    <div class="introRow">
      <div><strong>图片 · 视频</strong><p>使用小云雀 Key 连接官方服务，生成结果保存到当前项目。</p></div>
      <el-tag :type="snapshot?.hasKey ? 'success' : 'info'" effect="plain">{{ snapshot?.hasKey ? '已配置 Key' : '未配置' }}</el-tag>
    </div>
    <el-alert v-if="error" :title="error" type="error" :closable="false" showIcon />
    <el-alert v-if="snapshot && !snapshot.cliReady" title="小云雀 CLI 尚未安装，请按项目接入文档安装后重新构建。" type="warning" :closable="false" showIcon />
    <el-form labelPosition="top" @submit.prevent="save">
      <el-form-item label="API Key">
        <el-input v-model="accessKey" type="password" showPassword autocomplete="new-password" :disabled="busy" :placeholder="snapshot?.hasKey ? '已保存；留空保留原 Key，填写可替换' : '填写小云雀 API Key'" aria-label="小云雀 API Key" />
      </el-form-item>
      <el-form-item label="空间 ID">
        <el-input v-model="teamId" :disabled="busy" placeholder="0" aria-label="小云雀空间 ID" />
        <span class="fieldHint">0 为个人空间；使用团队空间时填写对应 ID。</span>
      </el-form-item>
      <el-form-item>
        <div class="reuseRow">
          <el-checkbox v-model="reuseCanvas" :disabled="busy">复用画布</el-checkbox>
          <el-input v-model="threadId" :disabled="busy" placeholder="会话 ID（thread_id），留空自动创建" aria-label="小云雀复用会话 ID" />
        </div>
        <span class="fieldHint">勾选后复用有效 ID；为空或明确无效时新建并记住。不勾选则每次新建，也会回填最新 ID。</span>
      </el-form-item>
      <div class="actionRow">
        <el-button type="primary" :loading="action === 'save'" :disabled="busy || !snapshot || !dirty" @click="save">保存</el-button>
        <el-button :loading="action === 'verify'" :disabled="!canConnect" @click="verify">验证连接</el-button>
        <el-button :loading="action === 'sync'" :disabled="!canConnect" @click="sync">同步模型</el-button>
        <el-button v-if="snapshot?.hasKey" text type="danger" :disabled="busy || dirty" @click="clearKey">清除 Key</el-button>
      </div>
      <p class="privacyHint">Key 仅保存在本机服务端，保存后不会返回浏览器。{{ dirty ? '请先保存，再验证或同步。' : verified ? '连接验证通过。' : '' }}</p>
    </el-form>
    <div class="modelSection">
      <div class="sectionHeading"><strong>可用模型</strong><span>{{ imageCount }} 图片 · {{ videoCount }} 视频</span></div>
      <p v-if="!snapshot?.syncedAt" class="fieldHint">保存 Key 后点击“同步模型”，即可在画布节点中选择小云雀模型。</p>
      <template v-else>
        <p class="fieldHint">上次同步 {{ new Date(snapshot.syncedAt).toLocaleString() }}</p>
        <div v-for="model in snapshot.models" :key="model.id" class="modelRow"><span>{{ model.name }}</span><el-tag size="small" type="info">{{ model.type === 'image' ? '图片' : '视频' }}</el-tag></div>
        <el-collapse v-if="snapshot.skipped.length" class="unsupportedModels">
          <el-collapse-item :title="`暂未适配 ${snapshot.skipped.length} 个模型`" name="skipped">
            <div v-for="item in snapshot.skipped" :key="item.name" class="skippedRow"><span>{{ item.name }}</span><small>{{ item.reason }}</small></div>
          </el-collapse-item>
        </el-collapse>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref } from "vue";
import { ElMessage } from "element-plus";
import http from "@/lib/http";
import { invalidateNodeModels } from "@toonflow/nodes-scaffold/nodeAi";

interface Snapshot {
  revision: string; hasKey: boolean; teamId: string; cliReady: boolean; syncedAt: string; reuseCanvas: boolean; threadId: string;
  models: { id: string; name: string; type: string }[];
  skipped: { name: string; reason: string }[];
}
const snapshot = ref<Snapshot>(), accessKey = ref(""), teamId = ref("0"), error = ref(""), action = ref(""), loading = ref(true), verified = ref(false);
const reuseCanvas = ref(true), threadId = ref("");
let refreshTimer: ReturnType<typeof setInterval> | undefined;
const controller = new AbortController();
const busy = computed(() => loading.value || !!action.value);
const dirty = computed(() => !!accessKey.value || teamId.value !== snapshot.value?.teamId || reuseCanvas.value !== snapshot.value?.reuseCanvas || threadId.value !== snapshot.value?.threadId);
const canConnect = computed(() => !!snapshot.value?.hasKey && snapshot.value.cliReady && !busy.value && !dirty.value);
const imageCount = computed(() => snapshot.value?.models.filter(model => model.type === "image").length ?? 0);
const videoCount = computed(() => snapshot.value?.models.filter(model => model.type === "video").length ?? 0);
function showError(cause: unknown) { if (!controller.signal.aborted) error.value = cause instanceof Error ? cause.message : "小云雀请求失败"; }
async function refresh() {
  if (action.value || document.hidden) return;
  try {
    const next = await http<Snapshot>({ method: "GET", url: "/api/xyq/status", signal: controller.signal });
    if (action.value) return;
    const previous = snapshot.value;
    if (!previous || teamId.value === previous.teamId) teamId.value = next.teamId;
    if (!previous || reuseCanvas.value === previous.reuseCanvas) reuseCanvas.value = next.reuseCanvas;
    if (!previous || threadId.value === previous.threadId) threadId.value = next.threadId;
    snapshot.value = next;
  }
  catch (cause) { showError(cause); }
  finally { loading.value = false; }
}
async function saveConfig(clear = false) {
  if (!snapshot.value || busy.value) return;
  if (!/^(0|[1-9]\d*)$/.test(teamId.value) || teamId.value.length > 30) { error.value = "空间 ID 须为 0 或正整数"; return; }
  action.value = "save"; error.value = "";
  try {
    snapshot.value = await http<Snapshot>({ method: "PUT", url: "/api/xyq/config", data: { expectedRevision: snapshot.value.revision, teamId: teamId.value, reuseCanvas: reuseCanvas.value, threadId: threadId.value, ...(clear ? { clearKey: true } : { accessKey: accessKey.value.trim() }) }, signal: controller.signal });
    threadId.value = snapshot.value.threadId; reuseCanvas.value = snapshot.value.reuseCanvas;
    accessKey.value = ""; verified.value = false; invalidateNodeModels("media");
    ElMessage.success(clear ? "已清除小云雀 Key" : "小云雀设置已保存");
  } catch (cause) { showError(cause); }
  finally { action.value = ""; }
}
async function save() { await saveConfig(); }
async function clearKey() { await saveConfig(true); }
async function verify() {
  if (!canConnect.value) return;
  action.value = "verify"; error.value = "";
  try { await http({ method: "POST", url: "/api/xyq/verify", timeout: 130000, signal: controller.signal }); verified.value = true; ElMessage.success("小云雀连接验证通过"); }
  catch (cause) { verified.value = false; showError(cause); }
  finally { action.value = ""; }
}
async function sync() {
  if (!canConnect.value) return;
  action.value = "sync"; error.value = "";
  try {
    snapshot.value = await http<Snapshot>({ method: "POST", url: "/api/xyq/sync", timeout: 600000, signal: controller.signal });
    verified.value = true; invalidateNodeModels("media"); ElMessage.success(`已同步 ${snapshot.value.models.length} 个小云雀模型`);
  } catch (cause) { showError(cause); }
  finally { action.value = ""; }
}
onMounted(() => { void refresh(); refreshTimer = setInterval(() => { void refresh(); }, 4000); });
onBeforeUnmount(() => { clearInterval(refreshTimer); accessKey.value = ""; controller.abort(); });
</script>

<style scoped lang="scss">
.xyqSettings {
  max-width: 680px;
  .introRow { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; margin-bottom: 22px;
    p { margin: 8px 0 0; color: var(--el-text-color-secondary); font-size: 13px; line-height: 1.6; }
  }
  .el-alert { margin-bottom: 18px; }
  .fieldHint, .privacyHint { color: var(--el-text-color-secondary); font-size: 12px; line-height: 1.7; }
  .fieldHint { margin-top: 6px; }
  .reuseRow { display: flex; align-items: center; gap: 14px; width: 100%; .el-checkbox { flex-shrink: 0; margin-right: 0; } .el-input { min-width: 0; } }
  .actionRow { display: flex; flex-wrap: wrap; gap: 8px; .el-button { margin-left: 0; } }
  .privacyHint { margin: 12px 0 0; }
  .modelSection { border-top: 1px solid var(--el-border-color-light); margin-top: 26px; padding-top: 20px;
    .sectionHeading { display: flex; justify-content: space-between; gap: 12px; span { font-size: 12px; color: var(--el-text-color-secondary); } }
    .modelRow { display: flex; justify-content: space-between; gap: 12px; padding: 10px 0; border-bottom: 1px solid var(--el-border-color-extra-light); font-size: 13px; }
    .unsupportedModels { margin-top: 16px; .skippedRow { display: flex; flex-direction: column; gap: 4px; padding: 8px 0; small { color: var(--el-text-color-secondary); } } }
  }
}
</style>

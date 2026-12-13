<template>
  <div class="xyqSettings" v-loading="loading">
    <div class="actionRow">
      <strong>小云雀账号</strong>
      <el-tag size="small" :type="connected ? 'success' : 'info'" effect="plain">{{ snapshot?.browserLinked ? '已关联网页登录' : snapshot?.hasKey ? '已配置 Key' : '待授权' }}</el-tag>
      <template v-if="!snapshot?.hasKey">
        <el-button v-if="!snapshot?.browserLinked" size="small" type="primary" :loading="action === 'login'" :disabled="!canLogin" @click="login(false)">网页授权并同步</el-button>
        <el-popconfirm title="将更换本机小云雀 CLI 凭据，其他共用该凭据的工具也会受影响。确定继续？" width="290" confirmButtonText="重新授权" cancelButtonText="取消" @confirm="login(true)">
          <template #reference><el-button size="small" :disabled="!canLogin">重新授权</el-button></template>
        </el-popconfirm>
        <el-button v-if="snapshot?.browserLinked" size="small" text :disabled="busy || dirty" @click="clearKey">断开关联</el-button>
      </template>
      <el-button v-else size="small" text type="danger" :disabled="busy || dirty" @click="clearKey">清除 Key</el-button>
      <el-button v-if="connected" size="small" :loading="action === 'verify'" :disabled="!canConnect" @click="verify">验证连接</el-button>
      <el-button class="syncButton" size="small" :loading="action === 'sync'" :disabled="!canConnect" @click="sync">同步模型</el-button>
    </div>
    <section v-if="connected && snapshot?.cliReady" class="account" aria-label="小云雀账号与积分" aria-live="polite">
      <div v-if="account" class="actionRow identity">
        <span class="avatar" aria-hidden="true"><icon-user :size="15" /></span>
        <strong v-if="account.uid">用户 ID {{ account.uid }}</strong>
        <strong v-else>API Key 授权</strong>
        <el-tag size="small" type="info" effect="plain">{{ account.teamId === "0" ? "个人空间" : "团队空间 · " + account.teamId }}</el-tag>
        <span v-if="account.expiresAt">授权到期 {{ new Date(account.expiresAt).toLocaleString() }}</span>
        <span v-else-if="!account.uid">Key 模式不提供用户 ID</span>
      </div>
      <div class="actionRow">
        <strong>积分余额</strong>
        <el-button class="syncButton" size="small" :icon="IconRefresh" :loading="readingAccount" :disabled="!canConnect" @click="refreshAccount">刷新账号与余额</el-button>
      </div>
      <div class="actionRow summary" v-if="account && account.total !== null">
        <strong>{{ account.total.toLocaleString(undefined, { maximumFractionDigits: 6 }) }}</strong> 点可用
        <span>上次读取 {{ new Date(account.updatedAt).toLocaleString() }}</span>
      </div>
      <p v-else-if="readingAccount">正在读取账号和积分…</p>
      <p v-if="accountError || account?.notice" class="warning">{{ accountError || account?.notice }}</p>
    </section>
    <el-alert v-if="error" :title="error" type="error" :closable="false" showIcon />
    <el-alert v-if="snapshot && !snapshot.cliReady" title="小云雀 CLI 尚未安装，请按项目接入文档安装后重新构建。" type="warning" :closable="false" showIcon />
    <p v-if="action === 'login'">正在连接小云雀。如浏览器弹出官方授权页，请在页面确认。</p>
    <p v-else-if="snapshot?.browserLinked">网页登录凭据由官方 CLI 保管。登录失效时请选择“重新授权”。断开关联仅影响 myDream。</p>
    <p v-else-if="snapshot?.hasKey">Key 仅保存在本机服务端。保存后点击“同步模型”更新图片和视频模型。</p>
    <p v-else>网页授权优先复用官方 CLI 登录，授权后自动同步图片和视频模型。也可填写 API Key，保存后手动同步。Key 仅保存在本机服务端。</p>
    <el-form size="small" @submit.prevent="save">
      <div class="configRow">
        <el-input v-if="!snapshot?.browserLinked" v-model="accessKey" type="password" showPassword autocomplete="new-password" :disabled="busy" :placeholder="snapshot?.hasKey ? 'API Key 已保存，留空保留原 Key' : '填写小云雀 API Key'" aria-label="小云雀 API Key" />
        <label class="spaceField">空间 ID<el-input v-model="teamId" :disabled="busy" placeholder="0" aria-label="小云雀空间 ID" /></label>
        <span>0 为个人空间，团队请填写团队 ID</span>
      </div>
      <div class="configRow">
        <el-checkbox v-model="reuseCanvas" :disabled="busy">复用画布</el-checkbox>
        <el-input v-model="threadId" :disabled="busy" placeholder="会话 ID（thread_id），留空自动创建" aria-label="小云雀复用会话 ID" />
        <el-button nativeType="submit" :loading="action === 'save'" :disabled="busy || !snapshot || !dirty">保存配置</el-button>
      </div>
      <p>{{ reuseCanvas ? '会话 ID 为空或无效时会新建画布并记住 ID。' : '每次新建画布并回填最新会话 ID。' }}{{ dirty && snapshot ? '请先保存，再验证或同步。' : verified ? '连接验证通过。' : '' }}</p>
    </el-form>
    <p v-if="snapshot?.syncedAt">上次同步 {{ new Date(snapshot.syncedAt).toLocaleString() }}</p>
    <details v-if="snapshot?.skipped.length">
      <summary>暂未适配 {{ snapshot.skipped.length }} 个模型</summary>
      <p v-for="item in snapshot.skipped" :key="item.name">{{ item.name }} · {{ item.reason }}</p>
    </details>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch, watchEffect } from "vue";
import { ElMessage } from "element-plus";
import { IconRefresh, IconUser } from "@tabler/icons-vue";
import type { Presence } from "../mediaModel/channelPresence.vue";
import http from "@/lib/http";
import { invalidateNodeModels } from "@toonflow/nodes-scaffold/nodeAi";

interface Snapshot {
  revision: string; hasKey: boolean; browserLinked: boolean; teamId: string; cliReady: boolean; syncedAt: string; reuseCanvas: boolean; threadId: string;
  models: { id: string; name: string; type: string }[];
  skipped: { name: string; reason: string }[];
}
interface Account {
  revision: string; uid: string | null; expiresAt: number | null; teamId: string;
  total: number | null; notice: string; updatedAt: number;
}
const props = defineProps<{ active: boolean; monitor: boolean }>();
const emit = defineEmits<{ presence: [value: Presence] }>();
const observing = computed(() => props.active || props.monitor);
const statusFailed = ref(false);
const snapshot = ref<Snapshot>(), accessKey = ref(""), teamId = ref("0"), error = ref(""), action = ref(""), loading = ref(false), verified = ref(false);
const reuseCanvas = ref(true), threadId = ref("");
const controller = new AbortController();
const busy = computed(() => loading.value || !!action.value);
const dirty = computed(() => !!accessKey.value || teamId.value !== snapshot.value?.teamId || reuseCanvas.value !== snapshot.value?.reuseCanvas || threadId.value !== snapshot.value?.threadId);
const connected = computed(() => !!(snapshot.value?.browserLinked || snapshot.value?.hasKey));
const canLogin = computed(() => !!snapshot.value?.cliReady && !snapshot.value.hasKey && !busy.value && !dirty.value);
const canConnect = computed(() => connected.value && !!snapshot.value?.cliReady && !busy.value && !dirty.value);
const account = ref<Account>(), readingAccount = ref(false), accountError = ref("");
function presence(): Presence {
  if (action.value === "login") return { state: "授权中" };
  if (statusFailed.value || accountError.value) return { state: "待核验" };
  if (!snapshot.value || readingAccount.value) return { state: "查询中" };
  if (!snapshot.value.cliReady) return { state: "未安装" };
  if (!connected.value) return { state: "未登录" };
  const current = account.value;
  if (!current) return { state: "查询中" };
  const label = current.uid ? "ID " + current.uid : "API Key";
  if (current.expiresAt && current.expiresAt <= Date.now()) return { state: "授权失效" };
  if (current.total === null || current.notice) return { state: "待核验", account: label };
  return { state: "在线", account: label, credits: { total: current.total, updatedAt: current.updatedAt } };
}
watchEffect(() => emit("presence", presence()));
let accountRequest: AbortController | undefined;
function resetAccount() {
  accountRequest?.abort();
  accountRequest = undefined;
  readingAccount.value = false;
  account.value = undefined;
  accountError.value = "";
}
async function refreshAccount() {
  resetAccount();
  if (!observing.value || !connected.value || !snapshot.value?.cliReady) return;
  const request = new AbortController();
  accountRequest = request;
  readingAccount.value = true;
  try {
    const result = await http<Account>({ method: "GET", url: "/api/xyq/account", signal: request.signal, timeout: 18000 });
    if (request.signal.aborted) return;
    if (result.revision !== snapshot.value?.revision) {
      accountError.value = "配置已变化，请刷新账号与余额";
      return;
    }
    account.value = result;
  } catch (cause) {
    if (!request.signal.aborted) accountError.value = cause instanceof Error ? cause.message : "读取小云雀账号失败";
  } finally {
    if (request === accountRequest) readingAccount.value = false;
  }
}
function showError(cause: unknown) { if (!controller.signal.aborted) error.value = cause instanceof Error ? cause.message : "小云雀请求失败"; }
async function refresh() {
  if (!observing.value || action.value || document.hidden) return;
  try {
    const next = await http<Snapshot>({ method: "GET", url: "/api/xyq/status", signal: controller.signal });
    if (!observing.value || action.value) return;
    statusFailed.value = false;
    const previous = snapshot.value;
    if (!previous || teamId.value === previous.teamId) teamId.value = next.teamId;
    if (!previous || reuseCanvas.value === previous.reuseCanvas) reuseCanvas.value = next.reuseCanvas;
    if (!previous || threadId.value === previous.threadId) threadId.value = next.threadId;
    snapshot.value = next;
    if (previous?.revision !== next.revision || previous?.cliReady !== next.cliReady || (!account.value && !accountError.value && !readingAccount.value)) void refreshAccount();
  }
  catch (cause) { statusFailed.value = true; showError(cause); }
  finally { loading.value = false; }
}
async function saveConfig(clear = false) {
  if (!snapshot.value || busy.value) return;
  if (!/^(0|[1-9]\d*)$/.test(teamId.value) || teamId.value.length > 30) { error.value = "空间 ID 须为 0 或正整数"; return; }
  const unlink = snapshot.value.browserLinked && clear;
  action.value = "save"; error.value = "";
  try {
    snapshot.value = await http<Snapshot>({ method: "PUT", url: "/api/xyq/config", data: { expectedRevision: snapshot.value.revision, teamId: teamId.value, reuseCanvas: reuseCanvas.value, threadId: threadId.value, ...(clear ? { clearKey: true } : { accessKey: accessKey.value.trim() }) }, signal: controller.signal });
    threadId.value = snapshot.value.threadId; reuseCanvas.value = snapshot.value.reuseCanvas;
    void refreshAccount();
    accessKey.value = ""; verified.value = false; invalidateNodeModels("media");
    ElMessage.success(unlink ? "已断开小云雀关联" : clear ? "已清除小云雀 Key" : "小云雀设置已保存");
  } catch (cause) { showError(cause); }
  finally { action.value = ""; }
}
async function save() { await saveConfig(); }
async function clearKey() { await saveConfig(true); }
async function login(force: boolean) {
  if (!canLogin.value || !snapshot.value) return;
  resetAccount();
  action.value = "login";
  error.value = "";
  try {
    const next = await http<Snapshot>({ method: "POST", url: "/api/xyq/login", data: { expectedRevision: snapshot.value.revision, force }, timeout: 360000, signal: controller.signal });
    snapshot.value = next;
    threadId.value = next.threadId;
    void refreshAccount();
    verified.value = true;
    invalidateNodeModels("media");
  } catch (cause) {
    verified.value = false;
    showError(cause);
    return;
  } finally { action.value = ""; }
  await sync();
}
async function verify() {
  if (!canConnect.value) return;
  action.value = "verify"; error.value = "";
  try { await http({ method: "POST", url: "/api/xyq/verify", timeout: 130000, signal: controller.signal }); verified.value = true; ElMessage.success("小云雀连接验证通过"); }
  catch (cause) { verified.value = false; showError(cause); }
  finally { action.value = ""; void refreshAccount(); }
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
watch(observing, (visible, _, onCleanup) => {
  if (!visible) return;
  loading.value = !snapshot.value;
  void refresh();
  onCleanup(resetAccount);
}, { immediate: true });
watch(() => props.active, (active, _, onCleanup) => {
  if (!active) return;
  const timer = setInterval(() => { void refresh(); }, 4000);
  onCleanup(() => clearInterval(timer));
}, { immediate: true });
onBeforeUnmount(() => { accessKey.value = ""; controller.abort(); });
</script>

<style scoped lang="scss">
.xyqSettings {
  border-top: 1px solid var(--el-border-color-lighter);
  margin-top: 14px;
  padding-top: 14px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.65;

  .actionRow, .configRow {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    strong { font-size: 13px; color: var(--el-text-color-regular); }
    .el-button, .el-checkbox { margin: 0; }
    .syncButton { margin-inline-start: auto; }
  }
  .account {
    font-variant-numeric: tabular-nums;
    border-bottom: 1px solid var(--el-border-color-lighter);
    padding-bottom: 12px;
    .identity {
      margin: 10px 0 14px;
      padding-bottom: 14px;
      border-bottom: 1px solid var(--el-border-color-lighter);
      .avatar { display: grid; place-items: center; width: 26px; height: 26px; border-radius: 50%; background: var(--el-fill-color); color: var(--el-text-color-primary); }
      strong { color: var(--el-text-color-primary); }
    }
    .summary {
      margin-top: 8px;
      strong { font-size: 20px; color: var(--el-text-color-primary); }
      span { margin-inline-start: auto; }
    }
    .warning { color: var(--el-color-warning); }
  }
  .configRow {
    margin-top: 10px;
    > .el-input { flex: 1; min-width: 170px; }
    .spaceField {
      display: flex;
      align-items: center;
      gap: 8px;
      color: var(--el-text-color-regular);
      .el-input { width: 110px; }
    }
  }
  p, details, .el-alert { margin: 9px 0 0; }
  summary { cursor: pointer; }
}
</style>

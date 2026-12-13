<template>
  <section class="libtvSettings" aria-label="LibTV 渠道配置">
    <div class="syncLine">
      <strong>接入方式</strong>
      <el-radio-group :modelValue="mode" size="small" :disabled="busy" aria-label="LibTV 接入方式" @change="changeMode">
        <el-radio-button value="mcp">MCP · 推荐</el-radio-button>
        <el-radio-button value="cli">CLI · 备用</el-radio-button>
        <el-radio-button value="auto">同时启用</el-radio-button>
      </el-radio-group>
      <el-button class="syncButton" size="small" :disabled="busy || !libtvChannel.enabled" :loading="action === 'sync'" @click="run('sync')">同步模型</el-button>
    </div>
    <p v-if="!libtvChannel.enabled">渠道已停用。重新启用后按所选方式加载模型。</p>
    <p v-else-if="mode === 'auto'">同名模型优先显示 MCP，已选节点保留原接入方式。CLI 需独立授权。</p>
    <p v-else>{{ mode === 'mcp' ? '图片、视频和音频共享授权，每个本地项目单独绑定云端项目。' : '仅启用 CLI 图片、视频和音频模型。' }}其他接入方式的旧选择会保留，切回后可用。</p>
    <p v-if="mode !== 'cli'">同步或生成时若未登录，会打开授权页。生成失败不会自动切换到 CLI。</p>
    <p v-if="notice" class="notice" role="status">{{ notice }}</p>
    <el-alert v-if="error" type="error" :title="error" :closable="false" />
    <libtvBalance v-if="expanded && actualPlatform.isLocalDesktop && mode === 'cli'" :visible="visible" :disabled="busy || !libtvChannel.enabled" />
    <libtvMcpSettings v-if="mode !== 'cli'" :expanded="expanded" :visible="visible" @presence="mcpPresence = $event" :disabled="!libtvChannel.enabled" :inert="busy" />
    <section v-if="mode !== 'mcp'" class="cliPanel" aria-label="LibTV CLI 配置">
      <div class="syncLine">
        <strong>图片、视频与音频授权 · CLI</strong>
        <el-tag size="small" effect="plain" :type="connected ? 'success' : 'info'">{{ cliState }}</el-tag>
        <template v-if="status?.cliReady">
          <el-button v-if="status.cliCredentials !== undefined" size="small" text :loading="action === 'check'" :disabled="busy" @click="run('check')">检查登录</el-button>
          <el-popconfirm title="打开 LibTV 官方网页，为本机 CLI 单独授权？" width="260" confirmButtonText="打开授权页" cancelButtonText="取消" @confirm="run('login')">
            <template #reference>
              <el-button size="small" :loading="action === 'login'" :disabled="busy">网页授权</el-button>
            </template>
          </el-popconfirm>
        </template>
      </div>
      <p v-if="status && !status.cliReady">请安装官方 LibTV CLI 到用户目录的 .libtv 文件夹，重新打开设置后再同步。</p>
      <template v-else-if="status">
        <p>CLI 公开目录无需登录。{{ status.syncedAt ? '上次同步 ' + new Date(status.syncedAt).toLocaleString() : '生成前需网页授权。' }}</p>
        <div class="syncLine">
          <el-input v-model.trim="project" size="small" placeholder="CLI 目标项目 ID 或画布链接" aria-label="CLI 目标项目" :disabled="busy" clearable />
          <el-button size="small" :disabled="busy || project === savedProject" :loading="action === 'save'" @click="run('save')">保存项目</el-button>
        </div>
        <details v-if="status.skipped.length"><summary>CLI 未适配 {{ status.skipped.length }} 个模型</summary><p>{{ status.skipped.join('、') }}</p></details>
      </template>
    </section>
    <p class="billingNote">生成时会上传提示词和所选素材，可能消耗 LibTV 积分。停止本地等待不会撤销云端任务。</p>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch, watchEffect } from "vue";
import { invalidateNodeModels } from "@toonflow/nodes-scaffold/nodeAi";
import { saveSettings, settings } from "@/stores/settings";
import { libtvChannel, prepareLibTv, projectId, type LibTvMode } from "@/lib/libtvSession";
import http from "@/lib/http";
import { actualPlatform } from "@/lib/platform";
import type { Presence } from "./channelPresence.vue";
import libtvBalance from "./libtvBalance.vue";
import libtvMcpSettings from "./libtvMcpSettings.vue";

interface Status { cliReady: boolean; cliCredentials?: boolean; syncedAt: string; skipped: string[] }
const props = defineProps<{ saving: boolean; visible: boolean; expanded: boolean }>();
const emit = defineEmits<{ modeChange: [mode: LibTvMode]; presence: [value: Presence] }>();
const mcpPresence = ref<Presence>({ state: "查询中" });
const mode = computed(() => libtvChannel.value.mode);
const savedProject = computed(() => String(settings.value.libtvProjectId ?? ""));
const project = ref(savedProject.value);
const status = ref<Status>();
const connected = ref<boolean>();
const action = ref("");
const busy = computed(() => !!action.value || props.saving);
const error = ref("");
const notice = ref("");
const cliState = computed(() => {
  if (!status.value) return "状态待确认";
  if (!status.value.cliReady) return "未安装";
  if (connected.value !== undefined) return connected.value ? "已登录" : "未登录";
  if (status.value.cliCredentials === undefined) return "独立授权";
  return status.value.cliCredentials ? "已保存凭据" : "未检测到凭据";
});

watch(savedProject, value => { project.value = value; });
watchEffect(() => {
  if (mode.value !== "cli") {
    const value = mcpPresence.value;
    emit("presence", mode.value === "auto" ? { ...value, account: value.account ? "MCP · " + value.account : "MCP" } : value);
    return;
  }
  const state = action.value === "login" ? "授权中" : connected.value !== undefined ? (connected.value ? "在线" : "未登录")
    : status.value && !status.value.cliReady ? "未安装" : error.value ? "待核验" : "查询中";
  emit("presence", { state, account: "CLI" });
});
watch(() => props.visible && libtvChannel.value.enabled && (mode.value === "cli" || (mode.value === "auto" && props.expanded)) ? mode.value : "",
  (check, _, onCleanup) => {
    connected.value = undefined;
    if (!check) return;
    const request = new AbortController();
    onCleanup(() => request.abort());
    void checkCli(request.signal);
  }, { immediate: true });
async function checkCli(signal: AbortSignal) {
  try {
    const next = await http<Status>({ method: "GET", url: "/api/libtv/status", signal });
    if (signal.aborted) return;
    status.value = next;
    if (mode.value !== "cli" || !next.cliReady || action.value === "login" || action.value === "check") return;
    if (next.cliCredentials === false) {
      connected.value = false;
      return;
    }
    const result = await http<{ connected: boolean }>({ method: "GET", url: "/api/libtv/account", timeout: 20000, signal });
    if (!signal.aborted && connected.value === undefined && !["login", "check"].includes(action.value)) connected.value = result.connected;
  } catch (cause) { if (!signal.aborted) error.value = message(cause); }
}
function changeMode(value: unknown) {
  if (value !== "auto" && value !== "cli" && value !== "mcp") return;
  notice.value = error.value = "";
  emit("modeChange", value);
}

async function syncModels() {
  const selected = mode.value;
  const failures: string[] = [];
  const messages: string[] = [];
  // 仅同步目录。任一通道失败都不清空另一边已有的模型。
  const tasks: Promise<void>[] = [];
  if (selected !== "cli") tasks.push(prepareLibTv("sync").then(response => {
    const result = response?.result;
    messages.push(result ? `MCP 已同步图片 ${result.counts.image}、视频 ${result.counts.video}、音频 ${result.counts.audio}，跳过 ${result.skipped} 个` : "MCP 已取消同步");
  }).catch(cause => { failures.push("MCP · " + message(cause)); }));
  if (selected !== "mcp") tasks.push(http<Status>({ method: "POST", url: "/api/libtv/sync", timeout: 240000 }).then(value => {
    status.value = value;
    invalidateNodeModels("media");
    messages.push("CLI 目录已更新");
  }).catch(cause => { failures.push("CLI · " + message(cause)); }));
  await Promise.all(tasks);
  notice.value = messages.join("。");
  error.value = failures.join("。");
}

function message(cause: unknown) { return cause instanceof Error ? cause.message : "LibTV 操作失败"; }
async function run(kind: "sync" | "login" | "save" | "check") {
  if (busy.value) return;
  action.value = kind;
  error.value = notice.value = "";
  try {
    if (kind === "sync") await syncModels();
    else if (kind === "save") {
      const id = project.value ? projectId(project.value) : "";
      await saveSettings(() => ({ libtvProjectId: id }));
      project.value = id;
      notice.value = id ? "CLI 目标项目已保存" : "已清除 CLI 目标项目";
    } else if (kind === "login" || kind === "check") {
      connected.value = undefined;
      const login = kind === "login";
      const result = await http<{ connected: boolean }>({ method: login ? "POST" : "GET", url: login ? "/api/libtv/login" : "/api/libtv/account", timeout: login ? 220000 : 20000 });
      connected.value = result.connected;
    }
  } catch (cause) { error.value = message(cause); }
  finally { action.value = ""; }
}
</script>

<style scoped lang="scss">
.libtvSettings {
  border-top: 1px solid var(--el-border-color-lighter);
  margin-top: 14px;
  padding-top: 14px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.65;
  .syncLine { display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
    strong { font-size: 13px; color: var(--el-text-color-regular); }
    .el-input { flex: 1; min-width: 150px; }
    .el-button { margin: 0; }
    .syncButton { margin-inline-start: auto; }
  }
  .cliPanel, .billingNote { border-top: 1px solid var(--el-border-color-lighter); margin-top: 14px; padding-top: 14px; }
  .notice { color: var(--el-text-color-regular); }
  p { margin: 8px 0; }
  details { margin-top: 8px; }
  summary { cursor: pointer; }
  .el-alert { margin-top: 10px; }
}
</style>

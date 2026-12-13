<template>
  <section class="mcpPanel" aria-label="LibTV 账号与授权">
    <div class="line">
      <strong>LibTV 账号</strong>
      <el-tag :type="status?.authorized ? 'success' : 'info'" size="small" effect="plain">
        {{ !status ? "状态待确认" : status.pending ? "等待授权确认" : status?.authorized ? "生成已授权" : "未登录" }}
      </el-tag>
      <el-button v-if="status && !status.pending && !status.authorized" type="primary" size="small" :loading="busy === 'authorize'" :disabled="disabled || !!busy" @click="authorize">登录 LibTV</el-button>
      <a v-if="status?.pending && status.url" :href="status.url" target="_blank" rel="noopener noreferrer">{{ status.desktop ? '改用系统浏览器' : '重新打开授权页' }}</a>
      <el-button v-if="status?.pending" size="small" :disabled="!!busy" @click="cancel">取消登录</el-button>
      <el-button v-if="status?.authorized" class="refreshAccount" size="small" text :icon="IconRefresh" :loading="readingAccount" :disabled="disabled || !!busy" @click="refresh">刷新账号</el-button>
      <el-popconfirm v-if="status?.authorized || error" title="退出 myDream 的 LibTV 授权并断开积分同步？保留网页登录、CLI、模型和项目。" width="290" confirmButtonText="退出登录" cancelButtonText="取消" @confirm="disconnect">
        <template #reference><el-button size="small" text :disabled="!!busy">退出登录</el-button></template>
      </el-popconfirm>
    </div>
    <div v-if="status?.authorized && !disabled" class="identity" role="status">
      <template v-if="identity">
        <span class="avatar" aria-hidden="true">{{ Array.from(identity.nickname)[0] }}</span>
        <strong class="nickname" :title="identity.nickname">{{ identity.nickname }}</strong>
        <el-tag size="small" type="info" effect="plain" :title="identity.team">{{ space }}</el-tag>
        <span class="identifier" v-if="identity.userId">用户 ID {{ identity.userId }}</span>
        <button v-if="identity.userUuid" type="button" class="copyUuid" :title="'复制完整 UUID · ' + identity.userUuid" aria-label="复制 LibTV 用户 UUID" @click="copyUuid">
          UUID {{ identity.userUuid.slice(0, 6) }}…{{ identity.userUuid.slice(-4) }} <icon-copy :size="13" />
        </button>
      </template>
      <span v-else-if="readingAccount">正在读取授权账号…</span>
      <span v-else-if="accountError" class="warning">{{ accountError }}</span>
    </div>
    <p v-if="!status?.authorized">{{ actualPlatform.isLocalDesktop ? '在官方页面登录一次并确认授权，即可生成并同步个人积分。系统浏览器的登录不会自动带入此窗口。' : '请在浏览器登录 LibTV，确认授权后继续当前操作。' }}</p>
    <libtvBalance ref="balance" v-if="actualPlatform.isLocalDesktop && status?.authorized && visible && (expanded || !disabled)" mcp :visible="visible" :disabled="!!busy || disabled" :mcpName="identity?.nickname" :personal="identity?.personal ?? null" />
    <libtvProjectSettings v-if="visible && expanded" :inert="!!busy" />
    <p v-if="notice">{{ notice }}</p>
    <el-alert v-if="error || status?.error" type="error" :title="error || status?.error" :closable="false" />
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch, watchEffect } from "vue";
import { IconCopy, IconRefresh } from "@tabler/icons-vue";
import { ElMessage } from "element-plus";
import { writeClipboardText } from "@/lib/clipboard";
import http from "@/lib/http";
import { actualPlatform } from "@/lib/platform";
import type { Presence } from "./channelPresence.vue";
import libtvBalance from "./libtvBalance.vue";
import libtvProjectSettings from "./libtvProjectSettings.vue";
import { cancelLibTvLogin, libtvRevision, logoutLibTv, prepareLibTv, readLibTvStatus, type LibTvStatus } from "@/lib/libtvSession";

const props = defineProps<{ visible: boolean; disabled: boolean; expanded: boolean }>();
const emit = defineEmits<{ presence: [value: Presence] }>();
interface Identity { nickname: string; userId?: string | null; userUuid?: string | null; personal: boolean | null; team?: string | null }
const status = ref<LibTvStatus>();
const identity = ref<Identity>();
const balance = ref<InstanceType<typeof libtvBalance>>();
watchEffect(() => {
  if (identity.value) emit("presence", { state: "在线", account: identity.value.nickname, credits: balance.value?.credits });
});
const readingAccount = ref(false);
const accountError = ref("");
const space = computed(() => {
  const value = identity.value;
  if (value?.personal == null) return "空间未确认";
  return value.personal ? "个人空间" : value.team ? "团队 · " + value.team : "团队空间";
});
async function copyUuid() {
  const uuid = identity.value?.userUuid;
  if (!uuid) return;
  try {
    await writeClipboardText(uuid);
    ElMessage.success("已复制 LibTV 用户 UUID");
  } catch { ElMessage.error("无法写入剪贴板"); }
}
const busy = ref("");
const error = ref("");
const notice = ref("");
let timer: ReturnType<typeof setTimeout> | undefined;
let disposed = false;
let requestId = 0;

onMounted(refresh);
watch([() => props.visible, () => props.disabled], refresh);
watch(libtvRevision, refresh);
watch(() => props.expanded, expanded => { if (expanded && props.disabled) void refresh(); });
onBeforeUnmount(() => { disposed = true; clearTimeout(timer); });
async function refresh() {
  clearTimeout(timer);
  const id = ++requestId;
  readingAccount.value = false;
  accountError.value = "";
  identity.value = undefined;
  emit("presence", { state: "查询中" });
  if (!props.visible || disposed || (props.disabled && !props.expanded)) return;
  try {
    const next = await readLibTvStatus();
    if (id !== requestId || disposed) return;
    status.value = next;
    if (next.pending) {
      emit("presence", { state: "授权中" });
      timer = setTimeout(refresh, 1800);
      return;
    }
    if (!next.authorized || props.disabled) {
      emit("presence", { state: "未登录" });
      return;
    }
    readingAccount.value = true;
    const result = await http<Identity | null>({ method: "GET", url: "/api/libtv/mcp/identity", timeout: 16000 });
    if (id !== requestId || disposed) return;
    if (result) {
      identity.value = result;
    } else {
      const current = await readLibTvStatus();
      if (id !== requestId || disposed) return;
      status.value = current;
      emit("presence", { state: current.pending ? "授权中" : current.authorized ? "待核验" : "未登录" });
      if (current.pending) timer = setTimeout(refresh, 1800);
      if (current.authorized) accountError.value = "登录已变更，请刷新账号。";
    }
  } catch (cause) {
    if (id !== requestId || disposed) return;
    emit("presence", { state: "待核验" });
    if (readingAccount.value) accountError.value = "暂时无法读取授权账号，请稍后刷新。";
    else report(cause);
  } finally {
    if (id === requestId) readingAccount.value = false;
  }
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
    if (await prepareLibTv("login")) notice.value = "已登录，可同步图片、视频和音频模型。";
  });
}
function cancel() {
  const attempt = status.value?.attempt;
  if (attempt) return action("cancel", () => cancelLibTvLogin(attempt));
}
function disconnect() {
  return action("disconnect", async () => {
    await logoutLibTv();
    notice.value = "已退出 myDream 的 LibTV 授权并断开积分同步。网页登录和 CLI 保留。";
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
  .line { display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
    strong { color: var(--el-text-color-regular); font-size: 13px; }
    .el-button { margin: 0; }
    .refreshAccount { margin-inline-start: auto; }
  }
  .line a { color: var(--el-color-primary); }
  .identity {
    display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-top: 8px;
    .avatar { display: grid; place-items: center; width: 26px; height: 26px; border-radius: 50%; background: var(--el-fill-color); color: var(--el-text-color-primary); }
    .nickname { color: var(--el-text-color-primary); font-size: 13px; max-width: 18em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .el-tag { max-width: 16em;
      :deep(.el-tag__content) { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    }
    .identifier, .copyUuid { font-variant-numeric: tabular-nums; }
    .identifier { margin-inline-start: 4px; user-select: text; }
    .copyUuid { display: inline-flex; gap: 5px; align-items: center; border: 0; border-radius: 5px; background: transparent; padding: 3px 5px; color: inherit; font-size: inherit; cursor: pointer;
      &:hover, &:focus-visible { color: var(--el-text-color-primary); background: var(--el-fill-color-light); }
    }
    .warning { color: var(--el-color-warning); }
  }
  p { margin: 10px 0; }
  .el-alert { margin-top: 10px; }
}
</style>

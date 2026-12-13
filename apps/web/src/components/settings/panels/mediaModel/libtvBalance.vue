<template>
  <section v-if="state?.available || error" class="libtvBalance" aria-label="LibTV 套餐与积分">
    <div class="balanceLine">
      <strong>套餐与积分</strong>
      <el-tag v-if="state?.linked && !state.notice && !differentAccount" size="small" type="success" effect="plain">同步已开启</el-tag>
      <el-tag v-if="account" size="small" effect="plain" type="info">{{ account.plan }}</el-tag>
      <span v-if="account && (!mcp || account.name !== mcpName || differentAccount)" class="accountName" :title="account.name">{{ mcp ? '余额账号 · ' : '' }}{{ account.name }}</span>
      <span class="spacer" />
      <el-button v-if="!mcp || state?.notice || error || differentAccount" size="small" :disabled="disabled || !!busy" @click="update('open')">账户网页</el-button>
      <el-button size="small" :disabled="disabled || !!busy" :loading="busy === 'refresh'" @click="refreshBalance">{{ mcp && !state?.linked ? "连接积分" : "刷新余额" }}</el-button>
      <el-button v-if="state?.linked" text size="small" :disabled="!!busy" title="停止采样，保留网页和模型登录" @click="update('disconnect')">断开同步</el-button>
    </div>
    <template v-if="account">
      <div class="balanceLine summary">
        <strong>{{ account.total.toLocaleString() }}</strong> 点可用
        <span class="spacer" />
        上次读取 {{ new Date(account.updatedAt).toLocaleString() }}
      </div>
      <dl>
        <div v-for="(label, key) in buckets" :key="key">
          <dt>{{ label }}</dt>
          <dd>{{ account[key].toLocaleString() }}</dd>
        </div>
      </dl>
    </template>
    <p v-if="differentAccount" class="warning" role="status">当前授权账号或空间与上次同步的个人余额不一致，请核对账户网页并刷新余额。</p>
    <p v-else-if="!state?.linked && mcp && !state?.notice">点击「连接积分」使用已有网页登录。若之前只在系统浏览器授权过，需要在桌面窗口补登一次。</p>
    <p v-else-if="!state?.linked && !mcp">请在「账户网页」登录与 CLI 相同的个人账号，再点「刷新余额」。</p>
    <p v-else-if="state?.linked">
      {{ account ? '' : '同步已启用，刷新可查看余额。' }}生成前后按个人积分差推算消耗，用于下次预测。并发任务或读取失败时跳过，其他设备同时消费可能影响结果。
    </p>
    <p v-if="error || state?.notice" class="warning" role="status">{{ error || state?.notice }}</p>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { ElMessage } from "element-plus";
import http from "@/lib/http";
import type { Presence } from "./channelPresence.vue";
import { libtvRevision } from "@/lib/libtvSession";

const props = defineProps<{ visible: boolean; disabled: boolean; mcp?: boolean; mcpName?: string; personal?: boolean | null }>();
const buckets = { subscription: "会员订阅", prepaid: "通用充值", card: "模型卡", free: "免费积分" };
type Account = Record<keyof typeof buckets, number> & { name: string; plan: string; personal: boolean; total: number; updatedAt: number };
type Balance = { available: boolean; linked: boolean; account?: Account; notice: string };
const state = ref<Balance>();
const account = computed(() => state.value?.account);
const differentAccount = computed(() => !!(props.mcp && props.mcpName && account.value
  && (props.personal === false || props.mcpName !== account.value.name)));
const busy = ref("");
const error = ref("");

const credits = computed<Presence["credits"]>(() => {
  const current = account.value;
  if (!props.mcp || !props.visible || props.disabled || !props.personal || !props.mcpName
    || !state.value?.available || !state.value.linked || differentAccount.value || busy.value === "disconnect") return;
  if (!current || error.value || state.value.notice) return { refresh: refreshCredits, loading: !!busy.value };
  if (current.personal) return { total: current.total, plan: current.plan, updatedAt: current.updatedAt };
});
defineExpose({ credits });

async function refreshCredits() {
  if (disposed || !props.visible || props.disabled || !state.value?.linked || busy.value) return;
  await update("refresh");
  const warning = error.value || state.value?.notice;
  if (!disposed && warning) ElMessage.warning(warning);
}

let disposed = false;
function returnedFromAccount() {
  if (props.visible && !props.disabled && !disposed) void update("refresh");
}
onBeforeUnmount(() => {
  disposed = true;
  window.removeEventListener("focus", returnedFromAccount);
});
watch([() => props.visible, libtvRevision], ([visible]) => {
  window.removeEventListener("focus", returnedFromAccount);
  if (visible) void update();
}, { immediate: true });

async function refreshBalance() {
  const connect = props.mcp && !state.value?.linked && !state.value?.notice;
  await update("refresh");
  if (connect && !disposed && props.visible && !props.disabled && !error.value && !state.value?.linked && state.value?.notice) {
    await update("open");
  }
}
async function update(action?: "open" | "refresh" | "disconnect") {
  if (busy.value) return;
  window.removeEventListener("focus", returnedFromAccount);
  busy.value = action || "status";
  error.value = "";
  try {
    state.value = await http<Balance>({
      method: action ? "POST" : "GET", url: "/api/libtv/balance", data: action ? { action, mcp: props.mcp } : undefined, timeout: 18000,
    });
    if (action === "open" && props.mcp && props.visible && !disposed) {
      window.addEventListener("focus", returnedFromAccount, { once: true });
    }
    if (action === "refresh" || action === "disconnect") window.dispatchEvent(new Event("mediaConsumptionChanged"));
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : "未能读取积分，请稍后重试。";
  } finally { busy.value = ""; }
}
</script>

<style scoped lang="scss">
.libtvBalance {
  border-top: 1px solid var(--el-border-color-lighter);
  margin-top: 14px;
  padding-top: 14px;
  font-variant-numeric: tabular-nums;
  .balanceLine { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  strong { font-size: 13px; color: var(--el-text-color-regular); }
  .accountName { max-width: 16em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .spacer { flex: 1; }
  .el-button { margin: 0; }
  .summary { margin-top: 8px; }
  .summary strong { font-size: 20px; color: var(--el-text-color-primary); }
  dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(96px, 1fr)); gap: 8px; margin: 6px 0; }
  dl div { padding: 6px 12px; border-radius: 7px; background: var(--el-fill-color-light); }
  dd { margin: 0; font-size: 14px; color: var(--el-text-color-primary); }
  p { margin: 8px 0; }
  .warning { color: var(--el-color-warning); }
}
</style>

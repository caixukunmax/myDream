<template>
  <span class="channelPresence" :class="{ online: state === '在线', warning: state === '待核验' || state === '授权失效' }"
    role="status" :title="title">
    <span class="dot" aria-hidden="true" />
    <span class="state">{{ state }}</span>
    <span v-if="value?.account" class="account" dir="auto">{{ value.account }}</span>
    <template v-if="credits && 'total' in credits">
      <span v-if="credits.plan" class="plan">{{ credits.plan }}</span>
      <span class="creditSummary">{{ remaining }}</span>
    </template>
    <el-button v-else-if="credits" link size="small" :loading="credits.loading" @click="credits.refresh()">刷新积分</el-button>
  </span>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";

export type Presence = {
  state: "在线" | "未登录" | "查询中" | "授权中" | "授权失效" | "待核验" | "未安装";
  account?: string;
  credits?: { total: number; updatedAt: number; plan?: string } | { refresh: () => void; loading: boolean };
};
const props = defineProps<{ value?: Presence }>();
const online = ref(navigator.onLine);
function networkChanged() { online.value = navigator.onLine; }
window.addEventListener("offline", networkChanged);
window.addEventListener("online", networkChanged);
onBeforeUnmount(() => {
  window.removeEventListener("offline", networkChanged);
  window.removeEventListener("online", networkChanged);
});
const state = computed(() => online.value ? props.value?.state ?? "查询中" : "离线");
const credits = computed(() => state.value === "在线" ? props.value?.credits : undefined);
const remaining = computed(() => {
  const value = credits.value;
  if (!value || !("total" in value)) return "";
  return "剩余 " + value.total.toLocaleString(undefined, { maximumFractionDigits: 6 }) + " 点";
});
const title = computed(() => {
  const parts = [state.value, props.value?.account];
  const value = credits.value;
  if (value && "total" in value) parts.push(value.plan, remaining.value, "上次读取 " + new Date(value.updatedAt).toLocaleString());
  return parts.filter(Boolean).join(" · ");
});
</script>

<style scoped lang="scss">
.channelPresence {
  display: inline-flex;
  align-items: center;
  min-width: 0;
  gap: 5px;
  font-size: 12px;
  line-height: 18px;
  color: var(--el-text-color-secondary);
  .dot { flex: none; width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
  .state { flex: none; }
  &.online { color: var(--el-color-success); }
  &.warning { color: var(--el-color-warning); }
  .account, .plan {
    margin-inline-start: 4px;
    color: var(--el-text-color-secondary);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    text-overflow: ellipsis;
    overflow: hidden;
  }
  .plan { max-width: 12em; }
  .creditSummary {
    flex: none;
    margin-inline-start: 4px;
    padding-inline-start: 9px;
    border-inline-start: 1px solid var(--el-border-color);
    color: var(--el-text-color-regular);
    font-variant-numeric: tabular-nums;
    line-height: 13px;
    white-space: nowrap;
  }
  @media (max-width: 760px) { flex-wrap: wrap; }
}
</style>

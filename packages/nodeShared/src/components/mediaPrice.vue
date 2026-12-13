<template>
  <el-popover v-if="historyKey" v-model:visible="open" trigger="click" placement="top-end" :width="312" :showArrow="false" @show="refresh">
    <template #reference>
      <button type="button" class="mediaPrice historyPrice" aria-label="查看消耗记录与估算" @pointerdown.stop>
        <span>{{ label }}</span><icon-info-circle :size="14" aria-hidden="true" />
      </button>
    </template>
    <div class="consumption nodrag nopan nowheel" @pointerdown.stop @mousedown.stop @keydown.stop @wheel.stop @dblclick.stop>
      <header><strong>消耗记录</strong><span>{{ label }}</span></header>
      <p v-if="history?.samples">本项目同渠道、模型和参数下，最近 {{ history.samples }} 次{{ history.inferred ? "个人余额变动" : "已知消耗" }}的中位数。{{ history.inferred ? "余额差可能包含其他操作，可点击金额按账单修正。" : "" }}实际扣费以渠道账单为准。</p>
      <p v-else-if="history?.rows.length">渠道未返回消耗。可按账单补录本次请求的总积分，保存后用于估算。</p>
      <p v-else-if="history">本项目暂无相同参数的成功记录。生成后会自动记录渠道返回的实际积分。</p>
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="records">
        <div v-for="row in history?.rows" :key="row.taskId" class="record">
          <span :title="row.taskId">{{ formatTime(row.createdAt) }}</span>
          <span v-if="row.consumption?.source === 'provider'">{{ row.consumption.credits }} 积分 · 渠道</span>
          <form v-else-if="editing === row.taskId" @submit.prevent="save(row.taskId)">
            <input v-model="amount" type="text" inputmode="decimal" aria-label="本次总积分" placeholder="积分" :disabled="saving" />
            <el-button text size="small" :disabled="!validAmount || saving" @click="save(row.taskId)">保存</el-button>
            <el-button text size="small" :disabled="saving" @click="editing = ''">取消</el-button>
          </form>
          <div v-else>
            <el-button text size="small" :disabled="saving" @click="edit(row)">{{ row.consumption ? row.consumption.credits + (row.consumption.source === "balance" ? " 积分 · 推算" : " 积分 · 手动") : "补录积分" }}</el-button>
            <el-button v-if="row.consumption" text size="small" :disabled="saving" @click="requestHistory({ taskId: row.taskId, credits: null })">清除</el-button>
          </div>
        </div>
      </div>
    </div>
  </el-popover>
  <el-tooltip v-else v-model:visible="infoVisible" :content="priceLabel" :disabled="!priceLabel" placement="top" :showArrow="false" :trigger="['hover', 'focus']" :triggerKeys="[]" :popperStyle="{ maxWidth: '280px', lineHeight: '1.6', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }">
    <button type="button" class="mediaPrice" :aria-label="state.price?.price || priceLabel" :aria-busy="state.loading" @pointerdown.stop @click.stop="infoVisible = Boolean(priceLabel)">
      <span>{{ state.loading ? "正在估价…" : state.price ? state.price.price : "无法计算价格" }}</span>
      <icon-info-circle v-if="!state.loading && (!state.price || state.price.tips)" :size="14" aria-hidden="true" />
    </button>
  </el-tooltip>
</template>

<script setup lang="ts">
import { computed, onScopeDispose, ref, watch } from "vue";
import { ElButton, ElPopover, ElTooltip } from "element-plus";
import { IconInfoCircle } from "@tabler/icons-vue";
import { useNodeAi, type NodeMediaPriceRequest } from "@toonflow/nodes-scaffold/nodeAi";
import { useMediaPrice, type MediaQuote } from "../useMediaPrice";

const props = defineProps<{
  quote?: MediaQuote;
  input?: Omit<NodeMediaPriceRequest, "directory">;
  supported?: boolean;
}>();
const quote = props.quote ?? useMediaPrice(useNodeAi(), () => props.input!.mediaType, () => props.input, () => props.supported === true);
const { state } = quote;
quote.visible.value = true;
onScopeDispose(() => { quote.visible.value = false; });
const infoVisible = ref(false);
const priceLabel = computed(() => !state.value.supported ? "当前供应商尚未提供预估价格，无法提前计算费用。你仍可发起生成，实际费用以供应商结算为准。" : state.value.loading ? "正在查询预估价格" : state.value.error
  ? `价格查询失败：${state.value.error}。请检查供应商配置或稍后重试。`
  : state.value.price ? state.value.price.tips : "当前模型或参数组合暂无预估价格。你仍可发起生成，实际费用以供应商结算为准。");
type UsageRow = { taskId: string; createdAt: number; consumption?: { credits: number; source: "provider" | "manual" | "balance" } };
type History = { estimate: number | null; inferred: boolean; samples: number; rows: UsageRow[] };
const { historyKey } = quote;
const history = ref<History>();
const open = ref(false);
const saving = ref(false);
const editing = ref("");
const amount = ref("");
const error = ref("");
const validAmount = computed(() => /^\d+(?:\.\d+)?$/.test(amount.value.trim()) && Number(amount.value) <= 1_000_000_000);
const label = computed(() => {
  const value = history.value;
  if (!value) return error.value ? "消耗查询失败" : "正在估算…";
  if (value.estimate == null) return value.rows.length ? "补录消耗" : "暂无估算";
  return (value.inferred ? "余额推算 " : "估算 ") + Number(value.estimate.toPrecision(10)) + " 积分";
});
const formatter = new Intl.DateTimeFormat("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
function formatTime(at: number) { return formatter.format(at); }
function edit(row: UsageRow) {
  editing.value = row.taskId;
  amount.value = String(row.consumption?.credits ?? "");
  error.value = "";
}
function save(taskId: string) {
  if (validAmount.value) void requestHistory({ taskId, credits: Number(amount.value) });
}

let revision = 0;
async function requestHistory(change?: { taskId: string; credits: number | null }) {
  if (!historyKey.value || saving.value) return;
  const current = ++revision;
  saving.value = !!change;
  error.value = "";
  try {
    const response = await fetch("/api/ai/media/consumption", {
      method: "POST", headers: { "Content-Type": "application/json", "x-toonflow-workspace": "1" },
      body: JSON.stringify({ ...JSON.parse(historyKey.value), edit: change }), signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error(response.status === 404 ? "请重启桌面应用以启用消耗记录。" : "读取或保存失败，请重新打开消耗记录。");
    const result = await response.json();
    if (current !== revision) return;
    if (result.code !== 200) throw new Error(result.message || "消耗记录不可用");
    history.value = result.data;
    if (change) {
      editing.value = "";
      window.dispatchEvent(new Event("mediaConsumptionChanged"));
    }
  } catch (cause) {
    if (current === revision) error.value = cause instanceof Error ? cause.message : "消耗记录不可用";
  } finally {
    if (current === revision) saving.value = false;
  }
}
function refresh() { void requestHistory(); }
window.addEventListener("mediaConsumptionChanged", refresh);
onScopeDispose(() => { revision++; window.removeEventListener("mediaConsumptionChanged", refresh); });
watch(historyKey, (key, previous, onCleanup) => {
  revision++;
  open.value = false;
  editing.value = error.value = "";
  history.value = undefined;
  saving.value = false;
  if (!key) return;
  const timer = setTimeout(refresh, 350);
  onCleanup(() => clearTimeout(timer));
}, { immediate: true, flush: "sync" });
</script>

<style lang="scss" scoped>
.mediaPrice {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  max-width: 160px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--el-text-color-secondary);
  font-family: inherit;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  cursor: help;

  > span { overflow: hidden; text-overflow: ellipsis; }
  > svg { flex-shrink: 0; transform: translateY(1px); }
  &:hover { color: var(--el-text-color-primary); }
  &:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 3px; border-radius: 2px; }
}
.historyPrice { cursor: pointer; }
.consumption {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  header, .record, form { display: flex; align-items: center; justify-content: space-between; gap: 4px; }
  header { font-size: 13px; color: var(--el-text-color-primary); }
  p { margin: 8px 0; color: var(--el-text-color-secondary); line-height: 1.6; }
  p[role="alert"] { color: var(--el-color-danger); }
  .records { max-height: 210px; overflow: auto; }
  .record { border-top: 1px solid var(--el-border-color-lighter); min-height: 34px; }
  .el-button { padding: 3px 5px; margin-left: 0; }
  input { width: 68px; padding: 4px; color: inherit; background: var(--el-fill-color); border: 1px solid var(--el-border-color); border-radius: 5px; }
}
</style>

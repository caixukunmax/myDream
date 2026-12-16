<template>
  <div class="modelFee">
    <strong>{{ model.label }}</strong>
    <template v-if="rate">
      <div v-for="[tier, amount] in rate.tiers" :key="tier" class="feeTier">
        <span>{{ tier || "参考单价" }}</span>
        <b>¥{{ amount }} / {{ rate.unit }}</b>
      </div>
      <div v-if="rate.note">{{ rate.note }}</div>
      <small>公开参考价 · 2026-12-15<br />实际费用以渠道账单为准</small>
    </template>
    <template v-else-if="model.providerId === 'wxksai'">
      <div>暂无公开单价</div>
      <small>请登录无限扩散，在模型广场查看账号报价</small>
    </template>
    <template v-else-if="price">
      <div class="feeTier">当前预估 <b>{{ price.price }}</b></div>
      <small v-if="price.tips">{{ price.tips }}</small>
    </template>
    <template v-else-if="history?.estimate != null">
      <div class="feeTier">
        <span>{{ history.inferred ? "余额推算" : "历史估算" }}</span>
        <b>{{ Number(history.estimate.toPrecision(10)) }} 积分</b>
      </div>
      <small>本项目同参数最近 {{ history.samples }} 次的中位数<br />实际消耗以渠道账单为准</small>
    </template>
    <template v-else>
      <div>{{ status }}</div>
      <small v-if="!loading">实际费用以渠道账单为准</small>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, watch } from "vue";
import { requestConsumption, type MediaHistory, type MediaQuote } from "../useMediaPrice";
import { wxksaiRate } from "../wxksaiRates";

const props = defineProps<{
  model: { label: string; modelId: string; providerId: string };
  quote?: MediaQuote;
  selected: boolean;
}>();
const rate = computed(() => props.model.providerId === "wxksai" ? wxksaiRate(props.model.modelId) : undefined);
const price = computed(() => props.selected ? props.quote?.state.value.price : undefined);
const history = shallowRef<MediaHistory>();
const loading = ref(false);
const status = ref("");

// 仅在提示框显示时读取本地历史，切换行时取消上一次查询。悬浮不请求供应商。
watch(() => price.value ? undefined : props.quote?.historyFor(props.model), async (key, previous, onCleanup) => {
  history.value = undefined;
  loading.value = !!key;
  status.value = key ? "正在查询历史消耗…" : "暂无费用估算";
  if (!key) return;
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  try {
    const result = await requestConsumption(key, undefined, controller.signal);
    if (controller.signal.aborted) return;
    history.value = result;
    status.value = "暂无同参数的积分记录";
  } catch {
    if (!controller.signal.aborted) status.value = "暂时无法读取历史消耗";
  } finally {
    if (!controller.signal.aborted) loading.value = false;
  }
}, { immediate: true });
</script>

<style scoped lang="scss">
.modelFee {
  display: grid;
  gap: 5px;
  min-width: 178px;
  max-width: 260px;
  line-height: 1.5;
  font-size: 12px;
  color: var(--el-text-color-regular);
  white-space: normal;
  overflow-wrap: anywhere;
  strong { color: var(--el-text-color-primary); font-size: 13px; }
  .feeTier {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 20px;
    font-variant-numeric: tabular-nums;
    b { color: var(--el-color-primary); font-size: 14px; }
  }
  small { padding-top: 5px; border-top: 1px solid var(--el-border-color-lighter); color: var(--el-text-color-secondary); font-size: 11px; }
}
</style>

<template>
  <el-button
    class="sendButton"
    :icon="IconArrowUp"
    :loading="running"
    :disabled="running || disabled"
    :title="label"
    :aria-label="label" />
</template>

<script setup lang="ts">
import { computed } from "vue";
import { ElButton } from "element-plus";
import { IconArrowUp } from "@tabler/icons-vue";

const props = defineProps<{ running: boolean; disabled?: boolean; pendingRecovery: boolean; action: string }>();
const label = computed(() => props.running ? "生成中…" : props.pendingRecovery ? "复查任务" : props.action);
</script>

<style scoped lang="scss">
.sendButton {
  width: 38px;
  height: 32px;
  margin-left: 0;
  padding: 0;
  border-radius: 10px;
  --el-button-bg-color: var(--el-text-color-primary);
  --el-button-border-color: transparent;
  --el-button-text-color: var(--el-bg-color);
  --el-button-hover-bg-color: var(--el-text-color-regular);
  --el-button-hover-border-color: transparent;
  --el-button-hover-text-color: var(--el-bg-color);

  &.is-loading {
    width: 32px;
    background: #303030;
    border-color: transparent;
    color: #929292;
    &::before { display: none; }
  }
}
</style>

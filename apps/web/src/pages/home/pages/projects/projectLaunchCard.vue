<template>
  <button class="projectLaunch" type="button" :disabled="disabled || loading" :aria-busy="loading" title="选择空文件夹，新建本地项目" @click="emit('create')">
    <span class="launchSurface">
      <icon-loader-2 v-if="loading" class="isLoading" :size="23" aria-hidden="true" />
      <icon-plus v-else :size="23" aria-hidden="true" />
      开始创作
    </span>
    <span class="launchText">创建新的本地项目</span>
  </button>
</template>

<script setup lang="ts">
defineProps<{ disabled: boolean; loading: boolean }>();
const emit = defineEmits<{ create: [] }>();
</script>

<style lang="scss" scoped>
.projectLaunch {
  padding: 0; align-self: start; background: none; border: 0; border-radius: 10px; cursor: pointer; color: inherit; text-align: start; font: inherit;
  .launchSurface {
    display: flex; flex-direction: column; gap: 6px; align-items: center; justify-content: center;
    width: 100%; aspect-ratio: 16 / 9; border-radius: 10px; border: 1px solid var(--el-border-color); background: var(--el-fill-color);
    color: var(--el-text-color-primary); font-size: 14px; font-weight: 600; box-sizing: border-box;
    .dark & { background: #292929; border-color: #535353; }
    svg { color: var(--el-text-color-secondary); }
  }
  .launchText { display: block; margin-top: 9px; font-size: 14px; line-height: 20px; color: var(--el-text-color-secondary); }
  &:hover .launchSurface { border-color: var(--el-text-color-secondary); }
  &:disabled { opacity: .6; cursor: wait; }
}
</style>

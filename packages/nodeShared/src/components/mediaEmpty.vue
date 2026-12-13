<template>
  <div class="mediaEmpty" role="group" :aria-label="label">
    <div class="emptySymbol" aria-hidden="true"><slot name="symbol" /></div>
    <div v-if="$slots.default" class="emptyActions">
      <span>尝试：</span>
      <div class="nodrag nopan" @pointerdown.stop @mousedown.stop @click.stop @dblclick.stop>
        <slot />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
defineProps<{ label: string }>();
</script>

<style scoped lang="scss">
.mediaEmpty {
  position: relative;
  width: 100%;
  container: emptyCard / size;
  color: var(--el-text-color-placeholder);
  .emptySymbol {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    pointer-events: none;
    opacity: .8;
  }
  .emptyActions {
    position: absolute;
    inset: 48% 15px auto;
    color: var(--el-text-color-secondary);
    font-size: 11px;
    line-height: 20px;
    > div { width: fit-content; }
    :slotted(button) {
      display: flex;
      align-items: center;
      gap: 5px;
      padding: 0 7px;
      height: 26px;
      background: transparent;
      border: none;
      border-radius: 6px;
      cursor: pointer;
      color: var(--el-text-color-primary);
      font: inherit;
      font-weight: 600;
      white-space: nowrap;
      &:enabled:hover { background: var(--el-fill-color-dark); }
      &:disabled { opacity: .45; cursor: not-allowed; }
    }
  }
  &:has(.emptyActions) .emptySymbol { bottom: 34%; }
  @container emptyCard (max-height: 157px) {
    .emptyActions { display: none; }
    &:has(.emptyActions) .emptySymbol { bottom: 0; }
  }
}
</style>

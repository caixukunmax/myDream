<template>
  <el-select ref="selectRef" v-bind="$attrs">
    <template v-for="(_, slotName) in $slots" #[slotName]="slotProps">
      <slot :name="slotName" v-bind="slotProps ?? {}" />
    </template>
    <template v-if="media && openSettings && !$slots.footer" #footer>
      <button v-if="loadLibTv && libtv?.enabled.value" class="channelEntry" type="button" @mousedown.prevent @click="loadVideoModels">加载 LibTV · MCP 视频模型</button>
      <button class="channelEntry" type="button" @mousedown.prevent @click="manageChannels">管理模型渠道</button>
    </template>
    <template v-if="empty && !$attrs.loading && modelLoginGuide && !$slots.empty" #empty>
      <component :is="modelLoginGuide" @login="selectRef?.blur()" />
    </template>
  </el-select>
</template>

<script setup lang="ts">
import { inject, ref, type Component, type ComputedRef } from "vue";
import { ElSelect } from "element-plus";

defineOptions({ inheritAttrs: false });
defineProps<{ empty: boolean; media?: boolean; loadLibTv?: boolean }>();
const libtv = inject<{ enabled: ComputedRef<boolean>; load(): Promise<void> } | undefined>("libtvVideo", undefined);
function loadVideoModels() {
  selectRef.value?.blur();
  void libtv?.load();
}
const openSettings = inject<(id: string) => boolean>("openSettingsPanel");
function manageChannels() {
  selectRef.value?.blur();
  openSettings?.("mediaModel");
}
defineSlots<InstanceType<typeof ElSelect>["$slots"]>();
const selectRef = ref<InstanceType<typeof ElSelect>>();
const modelLoginGuide = inject<ComputedRef<Component | undefined> | undefined>("modelLoginGuide", undefined);
</script>

<style scoped lang="scss">
.channelEntry {
  width: 100%;
  border: 0;
  border-radius: 6px;
  padding: 7px;
  background: transparent;
  color: var(--el-color-primary);
  font-size: 12px;
  cursor: pointer;
  &:hover { background: var(--el-fill-color-light); }
}
</style>

<template>
  <div class="modelPicker nodrag nopan" :title="selection?.title" role="group">
    <el-cascader
      ref="picker"
      :key="pickerRevision"
      :modelValue="modelValue"
      :options="options"
      :props="cascadeProps"
      :placeholder="placeholder"
      :disabled="disabled"
      :filterable="filterable"
      :separator="separator"
      placement="top-start"
      :showArrow="false"
      @update:modelValue="select"
      @visibleChange="visibleChange">
      <template #prefix>
        <modelIcon v-if="selection && modelIcon" :model="selection.modelId" aria-hidden="true" />
        <slot v-else name="prefix" />
      </template>
      <template #default="{ data }">
        <el-tooltip v-if="media && menuOpen && data.modelId" placement="right" effect="light"
          :fallbackPlacements="['left', 'top', 'bottom']" :showAfter="250" :hideAfter="0"
          :offset="36" :enterable="false" :persistent="false" :popperStyle="{ pointerEvents: 'none' }">
          <template #content>
            <modelFee :model="data" :quote="quote" :selected="data.value === modelValue" />
          </template>
          <modelLabel class="feeTarget" :label="data.label" :modelId="data.modelId" :providerId="data.providerId" />
        </el-tooltip>
        <modelLabel v-else-if="data.modelId" :label="data.label" :modelId="data.modelId" :providerId="data.providerId" />
        <span v-else>{{ data.label }}</span>
      </template>
      <template #empty>
        <span v-if="loading">正在加载模型…</span>
        <component v-else-if="!groups.length && modelLoginGuide" :is="modelLoginGuide" @login="close" />
        <span v-else>{{ groups.length ? "未找到匹配的模型" : noDataText }}</span>
      </template>
      <template v-if="media && openSettings" #footer>
        <button v-if="loadLibTv && libtv?.enabled.value" class="channelEntry" type="button" @mousedown.prevent @click="loadMediaModels">同步 LibTV 模型</button>
        <button class="channelEntry" type="button" @mousedown.prevent @click="manageChannels">管理模型渠道</button>
      </template>
    </el-cascader>
  </div>
</template>

<script setup lang="ts">
import { computed, inject, ref, type Component, type ComputedRef } from "vue";
import { ElCascader, ElTooltip } from "element-plus";
import * as modelIcons from "@toonflow/model-icons";
import { getNodeModelKey, type NodeAiModel } from "@toonflow/nodes-scaffold/nodeAi";
import modelLabel from "./modelLabel.vue";
import modelFee from "./modelFee.vue";
import type { MediaQuote } from "../useMediaPrice";

type Choice = Pick<NodeAiModel, "providerId" | "modelId" | "routeId" | "label">;
const props = defineProps<{
  groups: { id: string; label: string; models: Choice[] }[];
  modelValue: string;
  placeholder: string;
  noDataText: string;
  disabled?: boolean;
  loading?: boolean;
  filterable?: boolean;
  media?: boolean;
  quote?: MediaQuote;
  loadLibTv?: boolean;
  showXyqSetup?: boolean;
}>();
const emit = defineEmits<{ "update:modelValue": [value: string]; visibleChange: [visible: boolean] }>();
const picker = ref<InstanceType<typeof ElCascader>>();
const modelIcon = modelIcons?.modelIcon;
const separator = ": ";
const pickerRevision = ref(0);
const menuOpen = ref(false);
function visibleChange(visible: boolean) {
  menuOpen.value = visible;
  emit("visibleChange", visible);
}
const xyqEnabled = inject<ComputedRef<boolean> | undefined>("xyqEnabled", undefined);
const openSettings = inject<(id: string) => boolean>("openSettingsPanel");
const xyqSetup = "setupXiaoyunque";
const cascadeProps = { expandTrigger: "hover", emitPath: false, hoverThreshold: 150 } as const;
// 展示名包含渠道，节点持久化仍使用原始供应商和模型标识。
const options = computed(() => {
  const groups = props.groups.map(group => ({
    value: group.id, label: group.label,
    children: group.models.map(model => ({
      value: getNodeModelKey(model), label: model.label, providerId: model.providerId, modelId: model.modelId,
      title: group.label + separator + model.label,
    })),
  }));
  if (props.showXyqSetup && xyqEnabled?.value && openSettings && !groups.some(group => group.value === "xiaoyunque")) {
    groups.push({ value: "xiaoyunque", label: "小云雀", children: [
      { value: xyqSetup, label: "授权与同步", providerId: "xiaoyunque", modelId: "", title: "小云雀授权与同步" },
    ] });
  }
  return groups;
});
const selection = computed(() => {
  for (const group of options.value) {
    const match = group.children.find(item => item.value === props.modelValue);
    if (match) return match;
  }
});
function select(value: unknown) {
  if (value === xyqSetup) {
    close();
    // 配置入口不修改节点的模型选择，清除级联组件内部的临时选中态。
    pickerRevision.value++;
    openSettings?.("xiaoyunque");
    return;
  }
  if (typeof value === "string" && options.value.some(group => group.children.some(item => item.value === value))) {
    emit("update:modelValue", value);
  }
}
function close() { picker.value?.togglePopperVisible(false); }
const libtv = inject<{ enabled: ComputedRef<boolean>; load(): Promise<void> } | undefined>("libtvMedia", undefined);
const modelLoginGuide = inject<ComputedRef<Component | undefined> | undefined>("modelLoginGuide", undefined);
function loadMediaModels() {
  close();
  void libtv?.load();
}
function manageChannels() {
  close();
  openSettings?.("mediaModel");
}
</script>

<style scoped lang="scss">
.feeTarget {
  width: 100%;
  // 将悬浮范围扩展到整行，点击仍由级联菜单处理。
  &::after { content: ""; position: absolute; inset: 0; }
}
.modelPicker {
  min-width: 0;
  :deep(.el-cascader) { width: 100%; }
  :deep(.el-input__wrapper) {
    padding: 0 2px;
    background: transparent;
    box-shadow: none;
    font-size: 12px;
    &:hover { background: var(--el-fill-color-light); }
    &:focus-within { outline: 1px solid var(--el-border-color); }
  }
  :deep(.el-input__inner) { text-overflow: ellipsis; }
  :deep(.el-input__inner[readonly]) { cursor: pointer; caret-color: transparent; }
  :deep(.el-input__prefix-inner > :last-child) { margin-right: 5px; }
  :deep(.el-input__suffix-inner > :first-child) { margin-left: 4px; }
}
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

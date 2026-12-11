<template>
  <div class="remoteNodeShell" :class="{ tagged: assignedTags.length }" :style="{ '--nodeTagColor': assignedTags[0]?.color, '--nodeTagSpace': `${assignedTags.length > 3 ? 80 : 30 + assignedTags.length * 10}px` }">
  <nodeSkeleton v-if="loading" loading :label="node.data.label || node.type" :handles="node.data.handles" :outputs="node.data.outputs" />
  <component v-else-if="component && !error && !runtimeError" :is="component" v-bind="$attrs" />
  <el-card v-else class="remoteNodeState failed" shadow="never" role="alert">
    <div class="stateHeader">
      <strong>{{ node.data.label || node.type }}</strong>
      <span class="stateLabel">error</span>
      <div class="stateActions nodrag nopan" @pointerdown.stop @mousedown.stop @dblclick.stop>
        <el-button :icon="IconRefresh" text :loading="reloading" title="重新加载节点" aria-label="重新加载节点" @click.stop="retry" />
        <el-button :icon="IconTrash" text title="移除节点" aria-label="移除节点" @click.stop="removeNodes(node.id)" />
      </div>
    </div>
    <p>{{ error || runtimeError || "远程节点未加载，请确认插件已安装并启用" }}</p>
  </el-card>
  <nodeTags v-if="tags" class="nodeTagAnchor" :nodeIds="[node.id]" />
  </div>
</template>

<script setup lang="ts">
import { computed, inject, onErrorCaptured, ref, watch, type Component } from "vue";
import { useNode, useVueFlow } from "@vue-flow/core";
import { ElButton, ElCard } from "element-plus";
import { IconRefresh, IconTrash } from "@tabler/icons-vue";
import { nodeSkeleton, type NodeData } from "@toonflow/nodes-scaffold/runtime";
import nodeTags from "./nodeTags.vue";
import type { CanvasTags } from "../useCanvasTags";

defineOptions({ inheritAttrs: false });
const props = defineProps<{ component?: Component | string; error?: string; loading?: boolean }>();
const { node } = useNode<NodeData>();
const tags = inject<CanvasTags>("canvasTags");
const assignedTags = computed(() => tags?.state.value.tags.filter(tag => Array.isArray(node.data.tagIds) && node.data.tagIds.includes(tag.id)) ?? []);
const { removeNodes } = useVueFlow();
const reload = inject<((type: string) => Promise<void>)>("reloadRemoteNode");
const runtimeError = ref("");
const reloading = ref(false);

onErrorCaptured(error => {
  runtimeError.value = error instanceof Error ? error.message : String(error);
  console.error(`远程节点 ${node.type} (${node.id}) 运行失败`, error);
  return false;
});
watch(() => props.component, () => { runtimeError.value = ""; });

async function retry() {
  if (!reload || reloading.value) return;
  reloading.value = true;
  try { await reload(node.type); }
  catch (error) { runtimeError.value = error instanceof Error ? error.message : String(error); }
  finally { reloading.value = false; }
}
</script>

<style scoped lang="scss">
.remoteNodeShell {
  position: relative;
  .nodeTagAnchor { position: absolute; top: 0; right: 2px; z-index: 3; }
  // 插件的双层 scoped 标题样式后加载，宿主预留的标签区域不能被其 padding 简写覆盖。
  :deep(.titleBar) { position: relative; padding-right: var(--nodeTagSpace) !important; }
  :deep(.titleBar .nodeActions) { position: absolute; grid-area: auto !important; right: var(--nodeTagSpace); top: -2px; }
  &:hover :deep(.titleBar .labelText), &:has(.contentCard.selected) :deep(.titleBar .labelText) { padding-right: 76px; }
  &.tagged :deep(.titleBar .labelText) { border-left: 3px solid var(--nodeTagColor); padding-left: 5px; }
  &.tagged :deep(.nodeSkeleton .cardContainer .contentCard) {
    border-color: var(--nodeTagColor);
    box-shadow: inset 0 0 0 1px var(--nodeTagColor), 0 0 0 1px var(--nodeTagColor), 0 0 0 4px color-mix(in srgb, var(--nodeTagColor) 20%, transparent);
  }
  &.tagged :deep(.nodeSkeleton .cardContainer .contentCard.el-card.selected) {
    border-color: var(--nodeTagColor);
  }
  &:hover :deep(.tagButton), &:focus-within :deep(.tagButton), &:has(.contentCard.selected) :deep(.tagButton) { opacity: 1; }
}
.remoteNodeState {
  width: 320px;
  &.failed { border-color: var(--el-color-danger); }
  .stateHeader {
    display: flex;
    align-items: center;
    gap: 8px;
    strong { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    .stateLabel { font-size: 12px; color: var(--el-text-color-secondary); }
    .stateActions {
      display: flex;
      .el-button { width: 28px; height: 28px; margin: 0; padding: 0; }
    }
  }
  &.failed .stateLabel { color: var(--el-color-danger); }
  p { margin: 10px 0 0; font-size: 12px; color: var(--el-text-color-secondary); white-space: pre-wrap; overflow-wrap: anywhere; }
}
</style>

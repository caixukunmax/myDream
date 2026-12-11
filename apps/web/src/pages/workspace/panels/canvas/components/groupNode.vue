<template>
  <div class="groupNode" :data-group-id="id" :class="{ selected, resizing: !!resize, tagged: !!primaryTag, dropTarget: groupActions?.targetId.value === id }" :style="{ '--nodeTagColor': primaryTag?.color }" @contextmenu.stop.prevent="openCreateMenu" @dblclick.stop="openCreateMenu">
    <div class="groupHeading">
      <el-popover v-if="!readOnly || currentType" v-model:visible="typeMenuVisible" trigger="click" placement="bottom-start" :width="150" :showArrow="false" :disabled="readOnly || groupActions?.busy.value">
        <template #reference>
          <button class="groupTypeButton nodrag nopan" :class="{ hasType: !!currentType }" type="button" :disabled="readOnly || groupActions?.busy.value" :aria-label="currentType ? `组类型：${currentType.label}` : '设置组类型'" aria-haspopup="menu" :aria-expanded="typeMenuVisible" @pointerdown.stop @mousedown.stop @click.stop @dblclick.stop @contextmenu.stop @keydown.stop>
            <component v-if="currentType" :is="typeIcons[currentType.value]" :size="13" />
            <span v-if="currentType">{{ currentType.label }}</span>
            <icon-chevron-down v-if="!readOnly" class="typeChevron" :size="12" />
          </button>
        </template>
        <div class="groupTypeMenu nodrag nopan nowheel" role="menu" aria-label="组类型" @pointerdown.stop @mousedown.stop @click.stop @dblclick.stop @contextmenu.stop @keydown.stop @keydown.esc.prevent="typeMenuVisible = false">
          <button v-for="option in groupTypes" :key="option.value" type="button" role="menuitemradio" :aria-checked="currentType?.value === option.value" :disabled="groupActions?.busy.value" @click="setType(option.value)">
            <component :is="typeIcons[option.value]" :size="16" />
            <span>{{ option.label }}</span>
            <icon-check v-if="currentType?.value === option.value" class="typeCheck" :size="14" />
          </button>
          <button class="clearType" type="button" role="menuitem" :disabled="!currentType || groupActions?.busy.value" @click="setType(null)">清除类型</button>
        </div>
      </el-popover>
      <input
        v-if="editingLabel && !readOnly"
        ref="labelInput"
        v-model="labelDraft"
        class="groupLabelInput nodrag nopan"
        aria-label="分组名称"
        @pointerdown.stop
        @mousedown.stop
        @click.stop
        @dblclick.stop
        @keydown.stop
        @keydown.enter="confirmLabel"
        @keydown.esc.prevent="editingLabel = false"
        @blur="saveLabel" />
      <span v-else class="groupLabel" :tabindex="readOnly ? undefined : 0" :title="readOnly ? data.label || '分组' : `${data.label || '分组'}（双击编辑名称）`" @dblclick.stop="editLabel" @keydown.enter.stop.prevent="editLabel">
        {{ data.label || "分组" }}
      </span>
      <nodeTags :nodeIds="[id]" :disabled="readOnly" />
    </div>
    <button
      v-for="corner in activeResizeHandles"
      :key="corner.name"
      class="resizeCorner nodrag nopan"
      :class="corner.name"
      type="button"
      :aria-label="`调整分组${corner.label}`"
      @pointerdown.stop.prevent="startResize($event, corner)"
      @pointermove.stop="moveResize"
      @pointerup.stop="finishResize"
      @pointercancel="finishResize"
      @lostpointercapture="finishResize"
      @mousedown.stop
      @click.stop
      @dblclick.stop
      @keydown.left.stop.prevent="changeSize(-16, 0)"
      @keydown.right.stop.prevent="changeSize(16, 0)"
      @keydown.up.stop.prevent="changeSize(0, -16)"
      @keydown.down.stop.prevent="changeSize(0, 16)" />
    <template v-if="!readOnly">
      <button v-for="edge in resizeEdges" :key="edge.name" class="resizeCorner nodrag nopan" :class="edge.name" type="button" :aria-label="`调整分组${edge.label}`" :title="automaticLayout ? '拖动组框自动紧凑排列；方向键微调' : '拖动调整组框，保留手动尺寸；方向键微调'" @pointerdown.stop.prevent="startResize($event, edge)" @pointermove.stop="moveResize" @pointerup.stop="finishResize" @pointercancel="finishResize" @lostpointercapture="finishResize" @mousedown.stop @click.stop @dblclick.stop @keydown.left.stop.prevent="changeSize(edge.x ? -16 : 0, 0)" @keydown.right.stop.prevent="changeSize(edge.x ? 16 : 0, 0)" @keydown.up.stop.prevent="changeSize(0, edge.y ? -16 : 0)" @keydown.down.stop.prevent="changeSize(0, edge.y ? 16 : 0)" />
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, ref, shallowRef, watch } from "vue";
import { useVueFlow, type GraphNode, type NodeProps } from "@vue-flow/core";
import { ElMessage, ElPopover } from "element-plus";
import { IconUser, IconMap, IconBox, IconChevronDown, IconCheck } from "@tabler/icons-vue";
import type { CanvasGroupActions } from "../useCanvasGroups";
import { groupTypes, type GroupType } from "../groupTypes";
import { readGroupLayout, saveGroupLayout } from "../groupLayout";
import nodeTags from "./nodeTags.vue";
import type { CanvasTags } from "../useCanvasTags";

const props = withDefaults(defineProps<NodeProps & { readOnly?: boolean }>(), { readOnly: false });
const flow = useVueFlow();
const groupActions = inject<CanvasGroupActions>("canvasGroupActions");
const tags = inject<CanvasTags>("canvasTags");
const primaryTag = computed(() => tags?.state.value.tags.find(tag => Array.isArray(props.data.tagIds) && props.data.tagIds.includes(tag.id)));
const typeMenuVisible = ref(false);
const typeIcons = { character: IconUser, map: IconMap, prop: IconBox };
const currentType = computed(() => groupTypes.find(type => type.value === props.data.groupType));
async function setType(groupType: GroupType | null) {
  if (props.readOnly || !groupActions) return;
  try {
    await groupActions.setType(props.id, groupType);
    typeMenuVisible.value = false;
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : "组类型设置失败"); }
}
const openGroupNodeMenu = inject<(event: MouseEvent, groupId: string) => void>("openGroupNodeMenu");
function openCreateMenu(event: MouseEvent) {
  if (!props.readOnly && !groupActions?.busy.value) openGroupNodeMenu?.(event, props.id);
}
const batchHistory = inject<((action: () => Promise<void>) => Promise<void>) | undefined>("batchCanvasHistory", undefined);
const editingLabel = ref(false);
const labelDraft = ref("");
const labelInput = ref<HTMLInputElement>();
const resizeCorners = [
  { name: "topLeft", label: "左上角", x: -1, y: -1 },
  { name: "topRight", label: "右上角", x: 1, y: -1 },
  { name: "bottomLeft", label: "左下角", x: -1, y: 1 },
  { name: "bottomRight", label: "右下角", x: 1, y: 1 },
] as const;
const automaticLayout = computed(() => props.data.groupLayout?.enabled === true);
const activeResizeHandles = computed(() => props.readOnly ? [] : automaticLayout.value ? [resizeCorners[3]] : resizeCorners);
const resizeEdges = [
  { name: "rightEdge", label: "宽度", x: 1, y: 0 },
  { name: "bottomEdge", label: "高度", x: 0, y: 1 },
] as const;
type ResizeCorner = typeof resizeCorners[number] | typeof resizeEdges[number];
const resize = shallowRef<{
  node: GraphNode;
  corner: ResizeCorner;
  element: HTMLElement;
  pointerId: number;
  point: { x: number; y: number };
  position: { x: number; y: number };
  width: number;
  height: number;
  resolve: () => void;
}>();

async function editLabel() {
  if (props.readOnly) return;
  labelDraft.value = props.data.label || "分组";
  editingLabel.value = true;
  await nextTick();
  labelInput.value?.select();
}

function saveLabel() {
  if (props.readOnly || !editingLabel.value) return;
  const label = labelDraft.value.trim();
  if (label) flow.updateNodeData(props.id, { label });
  editingLabel.value = false;
}

function confirmLabel(event: KeyboardEvent) {
  if (props.readOnly || event.isComposing) return;
  event.preventDefault();
  saveLabel();
}

function startResize(event: PointerEvent, corner: ResizeCorner) {
  if (props.readOnly || event.button !== 0 || resize.value || groupActions?.busy.value) return;
  const node = flow.findNode(props.id);
  if (!node) return;
  const element = event.currentTarget as HTMLElement;
  const pointerId = event.pointerId;
  const point = flow.screenToFlowCoordinate({ x: event.clientX, y: event.clientY });
  const action = () => new Promise<void>(resolve => {
    if (props.readOnly) return resolve();
    resize.value = {
      node, corner, element, pointerId, point,
      position: { ...node.position }, width: node.dimensions.width, height: node.dimensions.height, resolve,
    };
    node.resizing = true;
    element.setPointerCapture(pointerId);
  });
  void (batchHistory ? batchHistory(action) : action()).catch(error => {
    finishResize();
    ElMessage.error(error instanceof Error ? error.message : "分组缩放失败");
  });
}

function moveResize(event: PointerEvent) {
  if (props.readOnly) return finishResize();
  const state = resize.value;
  if (!state || event.pointerId !== state.pointerId) return;
  if (flow.findNode(props.id) !== state.node) return finishResize();
  const point = flow.screenToFlowCoordinate({ x: event.clientX, y: event.clientY });
  const width = Math.max(120, state.width + (point.x - state.point.x) * state.corner.x);
  const height = Math.max(80, state.height + (point.y - state.point.y) * state.corner.y);
  if (automaticLayout.value) {
    groupActions?.resizeFrame(props.id, width, height);
    return;
  }
  const position = {
    x: state.position.x + (state.corner.x < 0 ? state.width - width : 0),
    y: state.position.y + (state.corner.y < 0 ? state.height - height : 0),
  };
  const dx = position.x - state.node.position.x;
  const dy = position.y - state.node.position.y;
  for (const child of flow.getNodes.value) {
    if (child.parentNode === props.id) flow.updateNode(child.id, { position: { x: child.position.x - dx, y: child.position.y - dy } });
  }
  flow.updateNode(props.id, {
    position,
    style: { ...(typeof state.node.style === "object" ? state.node.style : {}), width: `${width}px`, height: `${height}px` },
  });
  state.node.dimensions = { width, height };
  saveGroupLayout(state.node, { ...readGroupLayout(state.node), width, height });
}

function finishResize(event?: PointerEvent) {
  const state = resize.value;
  if (!state || (event && event.pointerId !== state.pointerId)) return;
  resize.value = undefined;
  state.node.resizing = false;
  if (state.element.hasPointerCapture(state.pointerId)) state.element.releasePointerCapture(state.pointerId);
  state.resolve();
}

async function changeSize(dx: number, dy: number) {
  const node = flow.findNode(props.id);
  if (props.readOnly || !node || resize.value) return;
  if (!dx && !dy) return;
  const layout = readGroupLayout(node);
  try { await groupActions?.configure(props.id, {
    ...(dx ? { width: Math.max(120, Math.min(20000, layout.width + dx)) } : {}),
    ...(dy ? { height: Math.max(80, Math.min(20000, layout.height + dy)) } : {}),
  }); }
  catch (error) { ElMessage.error(error instanceof Error ? error.message : "分组缩放失败"); }
}

onBeforeUnmount(() => finishResize());
watch(() => props.readOnly, readOnly => {
  if (!readOnly) return;
  editingLabel.value = false;
  typeMenuVisible.value = false;
  finishResize();
});

watch(
  () => props.readOnly ? [] : flow.getNodes.value.filter(node => node.parentNode === props.id),
  children => {
    if (props.readOnly) return;
    // ACT: 拖动期间保持分组框不变，松手后由画布统一贴合内容。
    children.forEach(node => { node.expandParent = false; });
  },
  { immediate: true },
);
</script>

<style lang="scss" scoped>
.groupNode {
  position: relative;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  border: 1px solid var(--el-border-color);
  border-radius: var(--el-border-radius-base);
  background: color-mix(in srgb, var(--groupColor, var(--el-fill-color-light)) var(--groupOpacity, 25%), transparent);

  &.selected {
    border-color: color-mix(in srgb, var(--el-color-primary) 50%, var(--el-border-color));
  }
  &.tagged:not(.dropTarget) {
    border-color: var(--nodeTagColor);
    box-shadow: inset 0 0 0 1px var(--nodeTagColor), 0 0 0 1px var(--nodeTagColor), 0 0 0 4px color-mix(in srgb, var(--nodeTagColor) 20%, transparent);
  }
  &.dropTarget {
    border: 2px solid var(--el-color-primary);
    box-shadow: 0 0 0 4px color-mix(in srgb, var(--el-color-primary) 20%, transparent);
  }

  &:hover,
  &.selected,
  &.resizing {
    .resizeCorner { opacity: 1; }
    :deep(.tagButton) { opacity: 1; }
  }

  .groupHeading {
    position: absolute;
    left: 0;
    bottom: calc(100% + 8px);
    display: flex;
    align-items: center;
    gap: 4px;
    height: 22px;
    max-width: 100%;
    line-height: 20px;

    .groupTypeButton {
      display: inline-flex;
      flex-shrink: 0;
      align-items: center;
      justify-content: center;
      gap: 4px;
      height: 20px;
      padding: 0 3px;
      border: 1px solid transparent;
      border-radius: 4px;
      background: transparent;
      color: var(--el-text-color-secondary);
      font: inherit;
      font-size: 12px;
      white-space: nowrap;
      cursor: pointer;

      &.hasType { background: var(--el-fill-color-light); }
      &.hasType .typeChevron { display: none; }
      &:hover:not(:disabled),
      &:focus-visible {
        border-color: var(--el-border-color);
        color: var(--el-text-color-primary);

        .typeChevron { display: block; }
      }
      &:disabled { cursor: default; }
    }
  }

  .groupLabel {
    min-width: 0;
    color: var(--el-text-color-secondary);
    font-size: 12px;
    user-select: none;
    display: inline-block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .groupLabelInput {
    box-sizing: border-box;
    min-width: 0;
    width: 100%;
    height: 22px;
    padding: 0 3px;
    border: 1px solid var(--el-color-primary);
    border-radius: var(--el-border-radius-small);
    outline: none;
    background: var(--el-bg-color);
    color: var(--el-text-color-primary);
    font-family: inherit;
    font-size: 12px;
  }

  .resizeCorner {
    position: absolute;
    width: 9px;
    height: 9px;
    padding: 0;
    border: 1px solid var(--el-color-primary);
    border-radius: 2px;
    background: var(--el-bg-color);
    opacity: 0;
    touch-action: none;

    &:focus-visible { opacity: 1; }
    &.topLeft { top: -5px; left: -5px; cursor: nwse-resize; }
    &.topRight { top: -5px; right: -5px; cursor: nesw-resize; }
    &.bottomLeft { bottom: -5px; left: -5px; cursor: nesw-resize; }
    &.bottomRight { bottom: -5px; right: -5px; cursor: nwse-resize; }
    &.rightEdge { right: -5px; bottom: 16px; height: 32px; cursor: ew-resize; }
    &.bottomEdge { bottom: -5px; right: 16px; width: 32px; cursor: ns-resize; }
  }
}

.groupTypeMenu {
  display: grid;
  gap: 4px;

  button {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 6px 8px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--el-text-color-regular);
    font: inherit;
    font-size: 12px;
    text-align: left;
    cursor: pointer;

    &:hover:not(:disabled),
    &:focus-visible { background: var(--el-fill-color-light); }
    &[aria-checked="true"] { color: var(--el-color-primary); }
    &:disabled { color: var(--el-text-color-disabled); cursor: default; }

    .typeCheck { margin-left: auto; }
  }

  .clearType {
    margin-top: 4px;
    border-top: 1px solid var(--el-border-color-lighter);
    border-radius: 0;
  }
}
</style>

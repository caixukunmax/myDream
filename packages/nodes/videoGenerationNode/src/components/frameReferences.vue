<template>
  <div class="frameReferences nodrag nopan nowheel" role="group" aria-label="首尾帧参考图" @pointerdown.stop @mousedown.stop @dblclick.stop @keydown.stop>
    <template v-for="(slot, index) in slots" :key="slot.role">
      <el-button v-if="index" class="swapFrames" text :icon="IconArrowsExchange" :disabled="disabled || !slots.some(item => item.item)" title="交换首尾帧" aria-label="交换首尾帧" @click="emit('swap')" />
      <div class="frameSlot" :class="{ filled: slot.item, dropActive: dragRole === slot.role }" role="group" :aria-label="`${slot.label}槽位`" :data-drop-label="`释放设为${slot.label}`"
        @dragenter="dragOver($event, slot.role)" @dragover="dragOver($event, slot.role)" @dragleave="dragLeave" @drop="dropImage($event, slot.role)">
        <el-popover :visible="activeRole === slot.role" @update:visible="value => activeRole = value ? slot.role : undefined" trigger="click" placement="top-start" :width="260" :disabled="disabled" :showArrow="false">
          <template #reference>
            <button type="button" class="slotLabel" :disabled="disabled" :aria-label="`选择${slot.label}`" :aria-expanded="activeRole === slot.role">
              <span>{{ slot.label }}</span><icon-chevron-down :size="12" />
            </button>
          </template>
          <div class="framePicker nodrag nopan nowheel" @pointerdown.stop @mousedown.stop @keydown.stop>
            <div class="pickerTitle">选择{{ slot.label }}</div>
            <div class="frameChoices">
              <button v-for="choice in choices" :key="choice.id" type="button" :disabled="choice.disabled" :aria-pressed="assignments[slot.role] === choice.id" @click="select(slot.role, choice.id)">{{ choice.name }}</button>
            </div>
            <el-button text @click="activeRole = undefined; emit('asset', slot.role)">从素材库选择</el-button>
          </div>
        </el-popover>
        <referenceCard v-if="slot.item" :item="slot.item" :index="items.indexOf(slot.item) + 1" tabindex="0" @preview="url => emit('preview', slot.item!, url)" @remove="emit('remove', slot.role)" />
        <button v-else type="button" class="emptySlot" :disabled="disabled" :aria-label="`添加${slot.label}图片`" @click="activeRole = slot.role">
          <icon-photo-plus :size="20" /><span>拖入或选择</span>
        </button>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { ElButton, ElPopover } from "element-plus";
import { IconArrowsExchange, IconChevronDown, IconPhotoPlus } from "@tabler/icons-vue";
import type { NodeInputValue } from "@toonflow/nodes-scaffold/values";
import referenceCard from "@toonflow/node-shared/referenceCard";
import { useVueFlow } from "@vue-flow/core";
import { nodeImageDragType, readNodeImageDrag } from "@toonflow/node-shared/nodeReferenceDrag";

type FrameRole = "first" | "last";
const props = defineProps<{ items: NodeInputValue[]; assignments: Partial<Record<FrameRole, string | null>>; choices: { id: string; name: string; disabled?: boolean }[]; disabled?: boolean; firstOnly?: boolean }>();
const emit = defineEmits<{ select: [role: FrameRole, referenceId: string]; asset: [role: FrameRole]; remove: [role: FrameRole]; swap: []; preview: [item: NodeInputValue, url: string] }>();
const activeRole = ref<FrameRole>();
defineExpose({
  openPicker(role: FrameRole) {
    activeRole.value = role;
  },
});
const dragRole = ref<FrameRole>();
const { id: canvasRuntimeId } = useVueFlow();
const slots = computed(() => (props.firstOnly ? ["first"] as const : ["first", "last"] as const).map(role => ({
  role, label: role === "first" ? props.firstOnly ? "首帧锁定" : "首帧" : "尾帧",
  item: props.items.find(item => encodeURIComponent(JSON.stringify([item.source, item.sourceHandle])) === props.assignments[role]),
})));
function select(role: FrameRole, referenceId: string) {
  activeRole.value = undefined;
  emit("select", role, referenceId);
}
function dragOver(event: DragEvent, role: FrameRole) {
  if (!event.dataTransfer?.types.includes(nodeImageDragType)) return;
  event.preventDefault();
  event.stopPropagation();
  event.dataTransfer.dropEffect = props.disabled ? "none" : "link";
  dragRole.value = props.disabled ? undefined : role;
}
function dragLeave(event: DragEvent) {
  if (event.relatedTarget instanceof Node && (event.currentTarget as HTMLElement).contains(event.relatedTarget)) return;
  dragRole.value = undefined;
}
function dropImage(event: DragEvent, role: FrameRole) {
  if (!event.dataTransfer?.types.includes(nodeImageDragType)) return;
  event.preventDefault();
  event.stopPropagation();
  dragRole.value = undefined;
  if (props.disabled) return;
  const key = readNodeImageDrag(event, canvasRuntimeId);
  if (key && props.choices.some(choice => choice.id === key && !choice.disabled)) select(role, key);
}
</script>

<style scoped lang="scss">
.frameReferences {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
  .frameSlot {
    position: relative;
    width: 88px;
    flex-shrink: 0;
    .slotLabel {
      display: flex;
      align-items: center;
      justify-content: space-between;
      width: 100%;
      padding: 0 2px 5px;
      border: 0;
      background: transparent;
      color: var(--el-text-color-secondary);
      font: inherit;
      font-size: 12px;
      cursor: pointer;
    }
    &.filled .slotLabel { color: var(--el-color-primary); }
    &.dropActive::after {
      content: attr(data-drop-label);
      position: absolute;
      inset: 18px -2px -2px;
      display: grid;
      place-items: center;
      border: 2px solid var(--el-color-primary);
      border-radius: var(--el-border-radius-base);
      background: color-mix(in srgb, var(--el-bg-color-overlay) 88%, transparent);
      color: var(--el-color-primary);
      font-size: 12px;
      pointer-events: none;
    }
    :deep(.referenceItem) { width: 88px; height: 56px; cursor: pointer; }
    .emptySlot {
      display: flex;
      align-items: center;
      justify-content: center;
      flex-direction: column;
      gap: 3px;
      width: 88px;
      height: 56px;
      border: 1px dashed var(--el-border-color);
      border-radius: var(--el-border-radius-base);
      background: var(--el-fill-color-light);
      color: var(--el-text-color-placeholder);
      font-size: 10px;
      cursor: pointer;
      &:hover { border-color: var(--el-color-primary); color: var(--el-color-primary); }
    }
    button:disabled { cursor: not-allowed; opacity: 0.5; }
    button:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 2px; }
  }
  .swapFrames { margin: 20px 0 0; padding: 5px; }
}
.framePicker {
  .pickerTitle { margin-bottom: 8px; font-size: 12px; color: var(--el-text-color-secondary); }
  .frameChoices {
    max-height: 200px;
    overflow-y: auto;
    button {
      display: block;
      width: 100%;
      padding: 8px;
      border: 0;
      border-radius: 4px;
      background: transparent;
      color: var(--el-text-color-primary);
      text-align: left;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      cursor: pointer;
      &:hover, &[aria-pressed="true"] { background: var(--el-fill-color); color: var(--el-color-primary); }
      &:disabled { opacity: 0.45; cursor: not-allowed; }
    }
  }
}
</style>

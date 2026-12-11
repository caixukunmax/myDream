<template>
  <el-popover :visible="true" virtualTriggering :virtualRef="anchor" placement="bottom-start" :fallbackPlacements="['top-start']" :appendTo="container" :width="340" :showArrow="false" :triggerKeys="[]" :persistent="false" :popperStyle="{ maxWidth: 'calc(100vw - 24px)', padding: '6px', background: '#fff', color: '#263142' }">
    <div ref="panel" class="promptMaterialMenu" @pointerdown.prevent @mousedown.prevent @keydown.stop>
      <div :id="listId" ref="list" class="materialOptions" role="listbox" aria-label="选择提示词素材">
        <promptReference v-for="(item, index) in items" :key="`${item.kind}:${item.path}:${item.label}`" :ref="value => setPreview(`${item.kind}:${item.path}:${item.label}`, value)" :name="item.label" text="" :matches="[item]" :files="files" :editing="true" :plain="true" placement="right-start" :fallbackPlacements="['left-start', 'top-start', 'bottom-start']">
          <button :id="`${listId}-${index}`" class="materialOption" type="button" role="option" :aria-selected="index === active" :aria-disabled="!!item.unavailable" :class="{ active: index === active, unavailable: item.unavailable }" tabindex="-1" :data-index="index" @mouseenter="active = index" @click.stop="select(index)">
            <span class="materialKind">{{ kinds[item.kind] }}</span><span class="materialName">{{ item.label }}<small v-if="item.unavailable">{{ item.unavailable }}</small></span>
          </button>
        </promptReference>
        <p v-if="!items.length" role="status">没有匹配的图片、视频或音频素材</p>
      </div>
    </div>
  </el-popover>
</template>

<script setup lang="ts">
import { nextTick, ref, watch } from "vue";
import { ElPopover } from "element-plus";
import type { WorkspaceFiles } from "@toonflow/nodes-scaffold/runtime";
import type { PromptMaterialOption } from "./artifact";
import promptReference from "./promptReference.vue";
const props = defineProps<{ items: PromptMaterialOption[]; anchor: { getBoundingClientRect: () => DOMRect; contextElement?: HTMLElement }; listId: string; files: WorkspaceFiles }>();
const emit = defineEmits<{ select: [item: PromptMaterialOption]; active: [index: number] }>();
const panel = ref<HTMLElement>();
const list = ref<HTMLElement>();
const active = ref(-1);
const previews = new Map<string, InstanceType<typeof promptReference>>();
const container = document.fullscreenElement instanceof HTMLElement ? document.fullscreenElement : document.body;
const kinds = { image: "图片", video: "视频", audio: "音频" };
watch(() => props.items, items => { active.value = items.findIndex(item => !item.unavailable); }, { immediate: true });
watch(active, async index => {
  emit("active", index);
  await nextTick();
  const option = list.value?.querySelector<HTMLElement>(`[data-index="${index}"]`);
  if (!option || !list.value) return;
  const top = option.offsetTop;
  if (top < list.value.scrollTop) list.value.scrollTop = top;
  else if (top + option.offsetHeight > list.value.scrollTop + list.value.clientHeight) list.value.scrollTop = top + option.offsetHeight - list.value.clientHeight;
}, { immediate: true });
function move(direction: number) {
  for (let offset = 1; offset <= props.items.length; offset++) {
    const index = (Math.max(0, active.value) + offset * direction + props.items.length) % props.items.length;
    if (!props.items[index]!.unavailable) { active.value = index; return; }
  }
}
function select(index: number) {
  const item = props.items[index];
  if (!item || item.unavailable) return false;
  emit("select", item); return true;
}
function choose() { return select(active.value); }
function setPreview(key: string, value: unknown) { if (value) previews.set(key, value as InstanceType<typeof promptReference>); else previews.delete(key); }
function containsTarget(target: Node) { return !!panel.value?.contains(target) || [...previews.values()].some(preview => preview.containsTarget(target)); }
function interactingWithPreview() { return [...previews.values()].some(preview => preview.interactingWithPreview()); }
defineExpose({ move, choose, containsTarget, interactingWithPreview });
</script>

<style scoped lang="scss">
.promptMaterialMenu {
  .materialOptions { position: relative; max-height: min(280px, 50dvh); overflow: auto; padding: 2px;
    .materialOption { display: flex; align-items: flex-start; gap: 9px; width: 100%; box-sizing: border-box; padding: 9px 10px; border: 0; border-radius: 5px; background: white; color: #263142; font: 13px/1.6 system-ui; text-align: left; cursor: pointer; &.active { background: #edf2ff; } &.unavailable { color: #8b94a3; cursor: not-allowed; }
      .materialKind { flex-shrink: 0; color: #5974b4; font-size: 11px; padding: 1px 5px; background: #f0f3fa; border-radius: 3px; }
      .materialName { min-width: 0; overflow-wrap: anywhere; small { display: block; font-size: 11px; color: #9b793c; } }
    }
    > p { padding: 10px; margin: 0; color: #8792a4; font: 12px/1.6 system-ui; }
  }
}
</style>

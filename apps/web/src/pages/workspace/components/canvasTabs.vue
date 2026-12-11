<template>
  <div class="canvasTabs">
    <div ref="strip" class="tabStrip" role="tablist" aria-label="项目内画布">
      <div v-for="(item, index) in canvases" :key="item.id" class="canvasTab" :class="{ active: item.id === activeId }">
        <button type="button" role="tab" class="tabSelect" :aria-selected="item.id === activeId" :title="`${item.id}，双击重命名`" :disabled="disabled || busy" @click="emit('select', item.id)" @dblclick="emit('rename', item.id)" @keydown="tabKey($event, index)"><icon-vector :size="14" /><span>{{ item.name }}</span></button>
        <el-dropdown trigger="click" placement="bottom-start" :showArrow="false" :disabled="disabled || busy" popperClass="desktopTabMenu canvasTabMenu" @visibleChange="loadList" @command="command => canvasCommand(String(command), item.id)">
          <button class="moreButton" type="button" :aria-label="`画布菜单 ${item.name}`" title="画布菜单" :disabled="disabled || busy"><icon-dots :size="15" /></button>
          <template #dropdown><el-dropdown-menu>
            <el-dropdown-item disabled title="暂不支持独立画布窗口">在新窗口打开</el-dropdown-item>
            <el-dropdown-item command="rename" :disabled="disabled || busy">重命名画布</el-dropdown-item>
            <el-dropdown-item command="copy" :disabled="disabled || busy">复制画布</el-dropdown-item>
            <el-dropdown-item command="remove" :disabled="disabled || busy || loading || allCanvases.length < 2" :title="allCanvases.length < 2 ? '项目里需要保留至少一个画布' : undefined">删除画布</el-dropdown-item>
            <el-dropdown-item command="close" :disabled="disabled || busy" divided title="仅关闭页签，保留画布文件">关闭页签</el-dropdown-item>
          </el-dropdown-menu></template>
        </el-dropdown>
      </div>
    </div>
    <button class="addCanvas" type="button" title="新增画布" aria-label="新增画布" :disabled="disabled || busy" @click="emit('add')"><icon-plus :size="17" /></button>
    <el-dropdown trigger="click" :disabled="disabled || busy" @visibleChange="loadList" @command="id => emit('select', String(id))">
      <button class="listButton" type="button" title="所有画布" aria-label="所有画布" :disabled="disabled || busy"><icon-list :size="17" /></button>
      <template #dropdown><el-dropdown-menu class="allCanvases"><el-dropdown-item v-if="loading" disabled>正在读取画布…</el-dropdown-item><el-dropdown-item v-for="item in allCanvases" :key="item.id" :command="item.id" :title="item.id"><icon-check v-if="item.id === activeId" :size="14" /><span>{{ item.id.replace(/\.json$/i, '') }}</span></el-dropdown-item></el-dropdown-menu></template>
    </el-dropdown>
  </div>
</template>

<script setup lang="ts">
import { nextTick, ref } from "vue";
import { ElMessage, ElDropdown, ElDropdownMenu, ElDropdownItem } from "element-plus";
import { IconDots } from "@tabler/icons-vue";
const props = defineProps<{ canvases: { id: string; name: string }[]; activeId: string; disabled?: boolean; busy?: boolean; listCanvases: () => Promise<{ id: string; name: string }[]> }>();
const emit = defineEmits<{ select: [id: string]; close: [id: string]; rename: [id: string]; copy: [id: string]; remove: [id: string]; add: [] }>();
const allCanvases = ref<{ id: string; name: string }[]>([]), loading = ref(false);
const strip = ref<HTMLElement>();
async function loadList(opened: boolean) {
  if (!opened || loading.value) return;
  loading.value = true;
  allCanvases.value = [];
  try { allCanvases.value = await props.listCanvases(); }
  catch (error) { ElMessage.error(error instanceof Error ? error.message : "无法读取画布列表"); }
  finally { loading.value = false; }
}
function canvasCommand(command: string, id: string) {
  if (props.disabled || props.busy) return;
  if (command === "rename") emit("rename", id);
  else if (command === "copy") emit("copy", id);
  else if (command === "close") emit("close", id);
  else if (command === "remove" && !loading.value && allCanvases.value.length > 1) emit("remove", id);
}
function tabKey(event: KeyboardEvent, index: number) {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key) || props.busy || props.disabled) return;
  event.preventDefault();
  const target = event.key === "Home" ? 0 : event.key === "End" ? props.canvases.length - 1 : (index + (event.key === "ArrowRight" ? 1 : -1) + props.canvases.length) % props.canvases.length;
  emit("select", props.canvases[target]!.id);
  void nextTick(() => strip.value?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[target]?.focus());
}
</script>

<style scoped lang="scss">
.canvasTabs { display: flex; align-items: center; gap: 4px; flex: 1; min-width: 0;
  button { display: inline-flex; align-items: center; justify-content: center; background: transparent; border: 0; color: var(--el-text-color-regular); font: inherit; cursor: pointer; &:hover { background: var(--el-fill-color); } &:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: -2px; } &:disabled { opacity: .45; cursor: wait; } }
  .listButton, .addCanvas { width: 28px; height: 28px; flex-shrink: 0; border-radius: 6px; }
  .tabStrip { display: flex; gap: 4px; min-width: 0; overflow-x: auto; scrollbar-width: thin;
    .canvasTab { display: flex; align-items: center; flex-shrink: 0; border-radius: 6px; background: var(--el-fill-color-extra-light); &.active { background: var(--el-fill-color); .tabSelect { color: var(--el-text-color-primary); } }
      .tabSelect { gap: 5px; height: 28px; padding: 0 8px; max-width: 156px; font-size: 12px; span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; } }
      .moreButton { width: 24px; height: 24px; margin-inline-end: 2px; border-radius: 4px; }
    }
  }
}
.allCanvases { max-width: 360px; max-height: 380px; overflow: auto; }
</style>

<template>
  <div v-if="tags" class="nodeTagControl">
  <el-popover v-model:visible="visible" trigger="click" placement="bottom-end" :width="256" :showArrow="false" :disabled="disabled" @show="refresh">
    <template #reference>
      <button class="tagButton nodrag nopan" :class="{ hasTags: assigned.length, batch: nodeIds.length > 1 || alwaysVisible }" type="button" :disabled="disabled" :aria-label="nodeIds.length > 1 ? '批量标签' : '节点标签'" :title="assigned.length ? assigned.map(tag => tag.name).join('、') : '添加标签'" aria-haspopup="dialog" :aria-expanded="visible" @pointerdown.stop @mousedown.stop @click.stop @dblclick.stop @contextmenu.stop @keydown.stop>
        <icon-tag :size="15" />
        <span v-for="tag in assigned.slice(0, 3)" :key="tag.id" class="tagDot" :style="{ background: tag.color }" />
        <span v-if="assigned.length > 3" class="tagMore">+{{ assigned.length - 3 }}</span>
      </button>
    </template>
    <div class="tagPanel nodrag nopan nowheel" role="dialog" aria-label="节点标签设置" @pointerdown.stop @mousedown.stop @click.stop @dblclick.stop @contextmenu.stop @keydown.stop @keydown.esc.prevent="visible = false">
      <el-input v-model="query" size="small" placeholder="搜索标签" aria-label="搜索标签" clearable />
      <p v-if="tags.state.value.error" class="tagError" role="alert">{{ tags.state.value.error }}</p>
      <div class="tagList">
        <div v-for="tag in filtered" :key="tag.id" class="tagRow">
          <el-checkbox :modelValue="count(tag.id) === nodeIds.length && nodeIds.length > 0" :indeterminate="count(tag.id) > 0 && count(tag.id) < nodeIds.length" :disabled="busy || !tags.state.value.ready" :aria-label="`标签：${tag.name}`" @change="toggle(tag.id, !!$event)">
            <span class="tagDot" :style="{ background: tag.color }" />{{ tag.name }}
          </el-checkbox>
          <button v-if="managing" type="button" class="editTag" :aria-label="`编辑标签：${tag.name}`" :disabled="busy" @click="edit(tag)"><icon-pencil :size="14" /></button>
        </div>
        <p v-if="!filtered.length && tags.state.value.ready" class="tagEmpty">没有匹配的标签</p>
      </div>
      <form v-if="editing" class="tagForm" @submit.prevent="save">
        <el-input v-model="draftName" size="small" maxlength="24" placeholder="标签名称" aria-label="标签名称" />
        <input v-model="draftColor" type="color" aria-label="标签颜色" />
        <el-button size="small" type="primary" nativeType="submit" :loading="busy" :disabled="!draftName.trim()">保存</el-button>
        <el-button size="small" :disabled="busy" @click="editing = false">取消</el-button>
      </form>
      <div class="tagFooter">
        <el-button text size="small" :disabled="busy" @click="edit()">＋ 新建标签</el-button>
        <el-button text size="small" :disabled="busy" @click="managing = !managing">{{ managing ? '完成管理' : '管理标签' }}</el-button>
      </div>
      <span v-if="nodeIds.length > 1" class="tagHint">应用于所选 {{ nodeIds.length }} 个节点，半选表示部分已有</span>
    </div>
  </el-popover>
  </div>
</template>

<script setup lang="ts">
import { computed, inject, ref } from "vue";
import { useVueFlow } from "@vue-flow/core";
import { ElButton, ElCheckbox, ElInput, ElMessage, ElPopover } from "element-plus";
import { IconTag, IconPencil } from "@tabler/icons-vue";
import type { ProjectTag } from "@toonflow/tool-canvas/runtime";
import type { CanvasTags } from "../useCanvasTags";

const props = defineProps<{ nodeIds: string[]; disabled?: boolean; alwaysVisible?: boolean }>();
const tags = inject<CanvasTags>("canvasTags");
const flow = useVueFlow();
const visible = ref(false), query = ref(""), busy = ref(false), managing = ref(false), editing = ref(false);
const draftId = ref<string>(), draftName = ref(""), draftColor = ref("#9b7be7");
const assigned = computed(() => tags?.state.value.tags.filter(tag => count(tag.id) > 0) ?? []);
const filtered = computed(() => tags?.state.value.tags.filter(tag => tag.name.toLocaleLowerCase().includes(query.value.trim().toLocaleLowerCase())) ?? []);
function count(id: string) {
  return props.nodeIds.filter(nodeId => {
    const ids = flow.findNode(nodeId)?.data.tagIds;
    return Array.isArray(ids) && ids.includes(id);
  }).length;
}
function report(error: unknown) { ElMessage.error(error instanceof Error ? error.message : "标签操作失败"); }
async function refresh() { try { await tags?.ready(true); } catch (error) { report(error); } }
async function toggle(id: string, checked: boolean) {
  busy.value = true;
  try { await tags?.assign([...props.nodeIds], checked ? [id] : [], checked ? [] : [id]); }
  catch (error) { report(error); }
  finally { busy.value = false; }
}
function edit(tag?: ProjectTag) {
  draftId.value = tag?.id; draftName.value = tag?.name ?? ""; draftColor.value = tag?.color ?? "#9b7be7"; editing.value = true;
}
async function save() {
  if (!tags) return;
  busy.value = true;
  try {
    await tags.save({ id: draftId.value, name: draftName.value.trim(), color: draftColor.value });
    editing.value = false;
  } catch (error) { report(error); }
  finally { busy.value = false; }
}
</script>

<style scoped lang="scss">
.nodeTagControl { display: inline-flex; flex-shrink: 0; }
.tagButton { display: inline-flex; align-items: center; justify-content: center; gap: 3px; height: 24px; min-width: 24px; padding: 0 4px; border: 0; border-radius: 4px; background: transparent; color: var(--el-text-color-secondary); cursor: pointer; opacity: 0;
  &:hover, &:focus-visible, &[aria-expanded="true"] { opacity: 1; color: var(--el-text-color-primary); background: var(--el-fill-color); }
  &.hasTags, &.batch { opacity: 1; }
  .tagMore { font-size: 10px; }
}
.tagDot { display: inline-block; flex-shrink: 0; width: 7px; height: 7px; border-radius: 50%; }
.tagPanel { display: flex; flex-direction: column; gap: 8px;
  .tagList { max-height: 224px; overflow-y: auto; }
  .tagRow { display: flex; align-items: center; justify-content: space-between; min-height: 29px;
    :deep(.el-checkbox) { flex: 1; min-width: 0; height: 29px; margin: 0; }
    :deep(.el-checkbox__label) { display: inline-flex; align-items: center; gap: 7px; font-size: 12px; overflow: hidden; text-overflow: ellipsis; }
    .editTag { display: flex; padding: 4px; background: transparent; border: 0; color: var(--el-text-color-secondary); cursor: pointer; }
  }
  .tagForm { display: grid; grid-template-columns: 1fr 28px; gap: 6px;
    input[type="color"] { box-sizing: border-box; width: 28px; height: 24px; padding: 1px; border: 1px solid var(--el-border-color); background: transparent; cursor: pointer; }
    .el-button { margin: 0; }
  }
  .tagFooter { display: flex; justify-content: space-between; border-top: 1px solid var(--el-border-color-lighter); padding-top: 4px; .el-button { margin: 0; padding: 4px; } }
  .tagEmpty, .tagHint, .tagError { margin: 0; font-size: 11px; color: var(--el-text-color-secondary); }
  .tagError { color: var(--el-color-danger); }
}
</style>

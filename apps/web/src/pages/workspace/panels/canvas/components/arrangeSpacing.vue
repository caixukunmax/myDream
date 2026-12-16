<template>
  <el-popover v-model:visible="open" trigger="click" placement="top-start" :width="306" :showArrow="false" @show="resetDraft">
    <template #reference>
      <el-button class="spacingToggle" text title="整理画布设置" aria-label="整理画布设置" :aria-expanded="open">
        <icon-chevron-down :size="14" />
      </el-button>
    </template>
    <div class="spacingPanel" @wheel.stop @pointerdown.stop @keydown.esc.stop="open = false">
      <div class="heading">
        <strong>节点间距</strong>
        <el-button link :disabled="saving" @click="draft = { ...defaultArrangeSpacing }">恢复默认</el-button>
      </div>
      <div v-for="axis in axes" :key="axis.key" class="spacingRow">
        <span>{{ axis.label }}</span>
        <el-slider v-model="draft[axis.key]" :aria-label="axis.label" :max="maxArrangeGap" :showTooltip="false" :disabled="saving" />
        <el-input-number v-model="draft[axis.key]" :aria-label="axis.label + '间距'" :min="0" :max="maxArrangeGap"
          :precision="0" :controls="false" size="small" :disabled="saving" />
        <span>px</span>
      </div>
      <el-checkbox v-model="draft.extraForEdges" :disabled="saving">连线横向额外留 {{ edgePadding }} px</el-checkbox>
      <div class="actions">
        <el-button size="small" :disabled="saving" @click="save(false)">保存</el-button>
        <el-button size="small" type="primary" :disabled="saving || !canArrange" @click="save(true)">保存并整理</el-button>
      </div>
    </div>
  </el-popover>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { IconChevronDown } from "@tabler/icons-vue";
import { ElMessage } from "element-plus";
import { defaultArrangeSpacing, edgePadding, maxArrangeGap } from "@/lib/canvasLayouts";
import { generalSettings, saveArrangeSpacing } from "@/stores/settings";

defineProps<{ canArrange: boolean }>();
const emit = defineEmits<{ arrange: [] }>();
const axes = [{ key: "horizontal", label: "横向" }, { key: "vertical", label: "纵向" }] as const;
const open = ref(false);
const saving = ref(false);
const draft = ref({ ...defaultArrangeSpacing });

function resetDraft() {
  draft.value = { ...generalSettings.value.canvasArrangeSpacing };
}

async function save(arrange: boolean) {
  if (saving.value) return;
  saving.value = true;
  try {
    await saveArrangeSpacing(draft.value);
    open.value = false;
    if (arrange) emit("arrange");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "间距保存失败");
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped lang="scss">
.spacingToggle.el-button {
  margin: 0 2px 0 -4px;
  padding: 0;
  width: 18px;
  height: 28px;
  &[aria-expanded="true"] { color: var(--el-color-primary); background: var(--el-fill-color); }
}
.spacingPanel {
  .heading, .actions { display: flex; align-items: center; }
  .heading { justify-content: space-between; margin-bottom: 8px; }
  .actions { justify-content: flex-end; margin-top: 10px; }
  .spacingRow {
    display: grid;
    grid-template-columns: auto 1fr 56px auto;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    .el-slider { width: auto; margin: 0 10px; --el-slider-button-size: 14px; --el-slider-height: 4px; }
    .el-input-number { width: 100%; }
    span:last-child { color: var(--el-text-color-secondary); }
  }
}
</style>

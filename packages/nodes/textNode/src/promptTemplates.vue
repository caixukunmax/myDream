<template>
  <span class="promptTemplates nodrag nopan" @pointerdown.stop @mousedown.stop @dblclick.stop>
    <el-popover v-model:visible="menuVisible" trigger="click" placement="bottom-start" :width="286" :showArrow="false" :disabled="disabled">
      <template #reference>
        <el-button text :disabled="disabled" :icon="IconWand" aria-label="提示词" :aria-expanded="menuVisible">
          提示词<icon-chevron-down :size="12" />
        </el-button>
      </template>
      <div class="presetMenu" @pointerdown.stop @mousedown.stop @wheel.stop>
        <div class="presetHeading">资产提取 · 点击复制</div>
        <button v-for="item in builtInPromptPresets" :key="item.id" class="presetItem" type="button" :title="item.prompt" @click="select(item)">
          <span>{{ item.label }}</span><small>{{ item.id === 'assetMaps' ? '描述 · 场景图片节点 · 分组' : item.id === 'assetProps' ? '描述 · 道具图片节点 · 分组' : '描述 · 主图 · 表情九宫格 · 音色 · 分组' }}</small>
        </button>
        <template v-if="state.items.length">
          <div class="presetHeading">我的提示词</div>
          <button v-for="item in state.items" :key="item.id" class="presetItem" type="button" :title="item.prompt" @click="select(item)"><span>{{ item.label }}</span></button>
        </template>
        <el-alert v-if="state.error" :title="state.error" type="error" :closable="false" />
        <div class="presetMenuFooter"><el-button text :icon="IconSettings" :disabled="!storage" @click="openManager">管理提示词…</el-button></div>
      </div>
    </el-popover>
  </span>
  <el-dialog v-model="managerVisible" title="管理提示词" width="min(760px, calc(100vw - 32px))" alignCenter appendToBody :closeOnClickModal="!saving">
    <div class="presetManager">
      <aside class="presetSidebar">
        <el-button :icon="IconPlus" :disabled="saving" @click="create">新增提示词</el-button>
        <div class="presetHeading">内置模板</div>
        <button v-for="item in builtInPromptPresets" :key="item.id" type="button" class="presetEntry" :class="{ current: selectedId === item.id }" :disabled="saving" @click="edit(item, true)">{{ item.label }}</button>
        <div class="presetHeading">我的提示词</div>
        <button v-for="item in state.items" :key="item.id" type="button" class="presetEntry" :class="{ current: selectedId === item.id }" :disabled="saving" @click="edit(item)">{{ item.label }}</button>
      </aside>
      <div class="presetEditor">
        <div class="presetBinding">适用节点：<el-tag size="small" type="info">文本节点</el-tag></div>
        <el-alert v-if="state.error" :title="state.error" type="error" :closable="false" />
        <el-alert v-if="builtIn" title="内置模板可复制为自己的版本。" type="info" :closable="false" />
        <label for="textPresetName">名称</label>
        <el-input id="textPresetName" v-model="label" :readonly="builtIn" :disabled="saving" :maxlength="80" placeholder="例如：检查角色一致性" />
        <label for="textPresetBody">提示词</label>
        <el-input id="textPresetBody" v-model="prompt" type="textarea" :rows="10" :maxlength="20000" :readonly="builtIn" :disabled="saving" placeholder="填写希望 AI 执行的完整要求，复制时会附上当前正文和节点引用。" />
        <small>提示词仅在文本节点中显示，跨项目保存。点击复制提示词、当前正文和节点引用，自行粘贴使用。</small>
        <div class="presetEditorActions">
          <el-button v-if="selectedId" :icon="IconCopy" :disabled="saving" @click="duplicate">复制为自定义</el-button>
          <el-button v-if="!builtIn && selectedId" text type="danger" :disabled="saving || !!state.error" :icon="IconTrash" @click="remove">删除</el-button>
          <el-button v-if="!builtIn" type="primary" :loading="saving" :disabled="!label.trim() || !prompt.trim() || !!state.error" @click="save">保存</el-button>
        </div>
      </div>
    </div>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, inject, ref } from "vue";
import { ElAlert, ElButton, ElDialog, ElInput, ElMessage, ElPopover, ElTag } from "element-plus";
import { IconChevronDown, IconCopy, IconPlus, IconSettings, IconTrash, IconWand } from "@tabler/icons-vue";
import { builtInPromptPresets, promptNodeType, promptPresetsKey, readPromptPresets, type PromptPreset } from "./promptPresets";

defineProps<{ disabled?: boolean }>();
const emit = defineEmits<{ select: [prompt: string] }>();
const storage = inject<{ getItem(key: string): string | null; setItem(key: string, value: string): Promise<void> } | undefined>("nodeSettingsStorage", undefined);
const state = computed(() => {
  try { return { items: readPromptPresets(storage?.getItem(promptPresetsKey) ?? null), error: "" }; }
  catch (error) { return { items: [] as PromptPreset[], error: error instanceof Error ? error.message : "读取提示词失败" }; }
});
const menuVisible = ref(false);
const managerVisible = ref(false);
const saving = ref(false);
const selectedId = ref("");
const builtIn = ref(false);
const label = ref("");
const prompt = ref("");
function select(item: PromptPreset) { menuVisible.value = false; emit("select", item.prompt); }
function edit(item: PromptPreset, original = false) { selectedId.value = item.id; label.value = item.label; prompt.value = item.prompt; builtIn.value = original; }
function create() { selectedId.value = ""; label.value = ""; prompt.value = ""; builtIn.value = false; }
function duplicate() { selectedId.value = ""; builtIn.value = false; label.value = `${label.value.slice(0, 72)}（副本）`; }
function openManager() { menuVisible.value = false; edit(builtInPromptPresets[0]!, true); managerVisible.value = true; }
async function persist(items: PromptPreset[]) {
  if (!storage) throw new Error("当前页面不支持保存提示词");
  const value = JSON.stringify(items);
  readPromptPresets(value);
  await storage.setItem(promptPresetsKey, value);
}
async function save() {
  if (saving.value || builtIn.value || state.value.error) return;
  saving.value = true;
  try {
    const item: PromptPreset = { id: selectedId.value || crypto.randomUUID(), label: label.value.trim(), prompt: prompt.value.trim(), nodeType: promptNodeType };
    const items = state.value.items;
    await persist(items.some(entry => entry.id === item.id) ? items.map(entry => entry.id === item.id ? item : entry) : [...items, item]);
    edit(item);
    ElMessage.success("已保存提示词");
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : "保存失败"); }
  finally { saving.value = false; }
}
async function remove() {
  if (saving.value || builtIn.value || !selectedId.value || state.value.error) return;
  saving.value = true;
  try { await persist(state.value.items.filter(item => item.id !== selectedId.value)); create(); }
  catch (error) { ElMessage.error(error instanceof Error ? error.message : "删除失败"); }
  finally { saving.value = false; }
}
</script>

<style scoped lang="scss">
.presetMenu {
  max-height: 420px;
  overflow-y: auto;
  .presetMenuFooter { margin-top: 6px; padding-top: 6px; border-top: 1px solid var(--el-border-color-light); }
}
.presetHeading { padding: 6px 8px; font-size: 12px; color: var(--el-text-color-secondary); }
.presetItem, .presetEntry {
  display: flex; flex-direction: column; gap: 3px; width: 100%; border: 0; border-radius: 5px;
  padding: 8px; background: transparent; color: var(--el-text-color-primary); text-align: left; font: inherit; cursor: pointer;
  &:hover, &:focus-visible, &.current { background: var(--el-fill-color-light); color: var(--el-color-primary); }
  small { font-size: 11px; color: var(--el-text-color-secondary); }
}
.presetManager {
  display: flex; gap: 18px; min-height: 370px;
  .presetSidebar { width: 170px; flex-shrink: 0; max-height: 480px; overflow-y: auto; }
  .presetEditor {
    flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 10px;
    label { font-size: 13px; }
    .presetBinding { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--el-text-color-secondary); }
    small { color: var(--el-text-color-secondary); }
    .presetEditorActions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; margin-top: auto; }
  }
}
@media (max-width: 600px) { .presetManager { flex-direction: column; .presetSidebar { width: 100%; max-height: 160px; } } }
</style>

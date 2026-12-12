<template>
  <section class="nodeMarkdownEditor" :class="{ compact }">
    <teleport :to="toolbarTarget || 'body'" :disabled="!toolbarTarget">
    <div v-if="compact" class="compactToolbar" role="toolbar" aria-label="正文排版工具" @pointerdown.stop @mousedown.stop @dblclick.stop @keydown.stop>
      <slot name="beforeTools" />
      <el-popover v-model:visible="paragraphVisible" trigger="click" placement="bottom-start" :width="180" :showArrow="false" popperClass="textFormatPopup" :disabled="locked || sourceMode || !ready">
        <template #reference><el-button class="paragraphButton" text :disabled="locked || sourceMode || !ready" aria-label="段落格式" @mousedown.prevent>{{ paragraphLabel }}<icon-chevron-down :size="12" /></el-button></template>
        <div class="paragraphOptions" @pointerdown.stop @mousedown.prevent @keydown.stop><button v-for="item in paragraphOptions" :key="item.value" type="button" :aria-pressed="paragraphLabel === item.label" @click="formatParagraph(item.value)">{{ item.label }}<span v-if="paragraphLabel === item.label">✓</span></button></div>
      </el-popover>
      <el-button text :disabled="locked || sourceMode || !ready" :class="{ active: isActive('bold') }" :icon="IconBold" title="粗体" aria-label="粗体" :aria-pressed="isActive('bold')" @mousedown.prevent @click="run('bold')" />
      <el-button text :disabled="locked || sourceMode || !ready" :class="{ active: isActive('italic') }" :icon="IconItalic" title="斜体" aria-label="斜体" :aria-pressed="isActive('italic')" @mousedown.prevent @click="run('italic')" />
      <el-button text :disabled="locked || sourceMode || !ready" :icon="IconMinus" title="分割线" aria-label="插入分割线" @mousedown.prevent @click="run('rule')" />
      <el-popover trigger="click" placement="bottom-end" :width="185" :showArrow="false" popperClass="textFormatPopup"><template #reference><el-button text :icon="IconDots" title="更多编辑操作" aria-label="更多编辑操作" @mousedown.prevent /></template><div class="editorExtra" @pointerdown.stop @mousedown.prevent @keydown.stop><el-button text :disabled="locked || sourceMode || !editor?.can().undo()" @click="run('undo')">撤销</el-button><el-button text :disabled="locked || sourceMode || !editor?.can().redo()" @click="run('redo')">重做</el-button><el-button text @click="copyText">复制正文</el-button><el-button text @click="sourceMode = !sourceMode">{{ sourceMode ? '切换到富文本' : '切换到原文' }}</el-button></div></el-popover>
      <el-button text :icon="IconMaximize" title="展开编辑" aria-label="展开编辑正文" @mousedown.prevent @click="emit('expand')" />
    </div>
    <div v-else class="editorToolbar" role="toolbar" aria-label="Markdown 编辑工具">
      <div class="toolbarGroup">
        <el-button class="toolButton" :class="{ active: editor?.isActive('heading') }" text :disabled="locked || sourceMode || !ready" title="标题" aria-label="标题" :aria-pressed="!!editor?.isActive('heading')" @mousedown.prevent @click="run('heading')"><icon-heading :size="17" /></el-button>
        <el-button class="toolButton" :class="{ active: editor?.isActive('bold') }" text :disabled="locked || sourceMode || !ready" title="加粗" aria-label="加粗" :aria-pressed="!!editor?.isActive('bold')" @mousedown.prevent @click="run('bold')"><icon-bold :size="17" /></el-button>
        <el-button class="toolButton" :class="{ active: editor?.isActive('italic') }" text :disabled="locked || sourceMode || !ready" title="斜体" aria-label="斜体" :aria-pressed="!!editor?.isActive('italic')" @mousedown.prevent @click="run('italic')"><icon-italic :size="17" /></el-button>
        <el-button class="toolButton" :class="{ active: editor?.isActive('bulletList') }" text :disabled="locked || sourceMode || !ready" title="列表" aria-label="列表" :aria-pressed="!!editor?.isActive('bulletList')" @mousedown.prevent @click="run('list')"><icon-list :size="17" /></el-button>
      </div>
      <div class="toolbarGroup">
        <el-button class="toolButton" text :disabled="locked || sourceMode || !editor?.can().undo()" title="撤销" aria-label="撤销" @mousedown.prevent @click="run('undo')"><icon-arrow-back-up :size="17" /></el-button>
        <el-button class="toolButton" text :disabled="locked || sourceMode || !editor?.can().redo()" title="重做" aria-label="重做" @mousedown.prevent @click="run('redo')"><icon-arrow-forward-up :size="17" /></el-button>
      </div>
      <span class="toolbarSpacer" />
      <div class="toolbarGroup">
        <el-button class="toolButton" text title="复制正文" aria-label="复制正文" @click="copyText"><icon-copy :size="17" /></el-button>
        <el-button class="toolButton" :class="{ active: sourceMode }" text :title="sourceMode ? '富文本' : '原文'" :aria-label="sourceMode ? '切换到富文本' : '切换到原文'" :aria-pressed="sourceMode" @click="sourceMode = !sourceMode"><component :is="sourceMode ? IconFileText : IconFileCode" :size="17" /></el-button>
      </div>
    </div>
    </teleport>
    <p v-if="error" class="editorError" role="alert">{{ error }}</p>
    <textarea v-if="sourceMode" ref="sourceInput" class="sourceEditor" :value="modelValue" :readonly="readonly" :disabled="disabled" :aria-label="ariaLabel || '编辑 Markdown 原文'" spellcheck="false" @input="updateSource" />
    <editor-content v-if="editor && !sourceMode" :editor="editor" class="richHost" />
    <p v-if="!compact || sourceMode" class="editorHint">富文本会规范化 Markdown；保留原始 HTML 写法请使用原文。</p>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from "vue";
import { Editor, EditorContent } from "@tiptap/vue-3";
import { ElButton } from "element-plus";
import { IconHeading, IconBold, IconItalic, IconList, IconArrowBackUp, IconArrowForwardUp, IconCopy, IconFileCode, IconFileText, IconChevronDown, IconMinus, IconDots, IconMaximize } from "@tabler/icons-vue";
import { ElPopover } from "element-plus";
import type { MarkdownProps } from "./markdownContent";
import markdownExtensions, { parseMarkdownContent, serializeMarkdown } from "./markdownExtensions";

const props = withDefaults(defineProps<MarkdownProps & { compact?: boolean; toolbarTarget?: HTMLElement }>(), { active: true });
const emit = defineEmits<{ "update:modelValue": [value: string]; expand: [] }>();
const sourceMode = ref(false);
const paragraphVisible = ref(false);
const sourceInput = ref<HTMLTextAreaElement>();
const selectionVersion = ref(0);
const paragraphOptions = [{ value: "paragraph", label: "正文" }, { value: "h1", label: "标题" }, { value: "h2", label: "小标题" }, { value: "h3", label: "副标题" }, { value: "orderedList", label: "有序列表" }, { value: "bulletList", label: "无序列表" }];
function isActive(type: string) { selectionVersion.value; return !!editor.value?.isActive(type); }
const paragraphLabel = computed(() => { selectionVersion.value; const current = editor.value; return current?.isActive("orderedList") ? "有序列表" : current?.isActive("bulletList") ? "无序列表" : current?.isActive("heading", { level: 1 }) ? "标题" : current?.isActive("heading", { level: 2 }) ? "小标题" : current?.isActive("heading", { level: 3 }) ? "副标题" : "正文"; });
const editor = shallowRef<Editor>();
const ready = computed(() => !!editor.value);
const error = ref("");
const locked = computed(() => !!(props.disabled || props.readonly));
let lastMarkdown = "";

function destroyEditor() {
  editor.value?.destroy();
  editor.value = undefined;
}
function rebuild() {
  destroyEditor();
  if (!props.active || sourceMode.value) return;
  error.value = "";
  try {
    lastMarkdown = props.modelValue;
    editor.value = new Editor({
      extensions: markdownExtensions({ files: props.files, resource: { path: props.path || "" } }),
      content: parseMarkdownContent(props.modelValue),
      editable: !locked.value,
      onTransaction() { selectionVersion.value++; },
      editorProps: {
        attributes: { class: "textNodeMarkdown", "aria-label": props.ariaLabel || "编辑文本内容", role: "textbox", "aria-multiline": "true" },
        transformPastedHTML: parseMarkdownContent,
        handlePaste(_view, event) {
          const current = editor.value;
          const clipboard = event.clipboardData;
          if (!current || locked.value || current.isActive("codeBlock") || clipboard?.getData("text/html")) return false;
          const text = clipboard?.getData("text/markdown") || clipboard?.getData("text/plain");
          return !!text && current.commands.insertContent(parseMarkdownContent(text));
        },
      },
      onUpdate({ editor: current }) {
        if (!props.active || sourceMode.value) return;
        lastMarkdown = serializeMarkdown(current);
        // 同步更新节点输出，关闭弹窗或保存画布时不等待防抖回调。
        emit("update:modelValue", lastMarkdown);
      },
    });
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : "编辑器加载失败，可切换原文继续编辑";
  }
}

watch([() => props.active, sourceMode, () => props.files, () => props.path], rebuild, { immediate: true, flush: "post" });
watch(() => props.modelValue, value => {
  if (!editor.value || !props.active || value === lastMarkdown) return;
  try {
    editor.value.commands.setContent(parseMarkdownContent(value), { emitUpdate: false });
    lastMarkdown = value;
  } catch (cause) { error.value = cause instanceof Error ? cause.message : "正文更新失败"; }
});
watch(locked, value => editor.value?.setEditable(!value, false));
onBeforeUnmount(destroyEditor);

function run(action: "heading" | "bold" | "italic" | "list" | "undo" | "redo" | "rule") {
  if (!editor.value || locked.value || !props.active) return;
  const chain = editor.value.chain().focus();
  if (action === "heading") chain.toggleHeading({ level: 2 }).run();
  else if (action === "bold") chain.toggleBold().run();
  else if (action === "italic") chain.toggleItalic().run();
  else if (action === "list") chain.toggleBulletList().run();
  else if (action === "rule") chain.setHorizontalRule().run();
  else if (action === "undo") chain.undo().run();
  else chain.redo().run();
}
function formatParagraph(value: string) {
  if (!editor.value || locked.value || sourceMode.value) return;
  paragraphVisible.value = false;
  const chain = editor.value.chain().focus();
  if (value === "bulletList") chain.toggleBulletList().run();
  else if (value === "orderedList") chain.toggleOrderedList().run();
  else {
    if (editor.value.isActive("bulletList")) chain.toggleBulletList();
    if (editor.value.isActive("orderedList")) chain.toggleOrderedList();
    if (value === "paragraph") chain.setParagraph().run();
    else chain.setHeading({ level: Number(value.slice(1)) as 1 | 2 | 3 }).run();
  }
}
function focus() { if (sourceMode.value) sourceInput.value?.focus(); else editor.value?.commands.focus(); }
defineExpose({ focus, copyText });
function updateSource(event: Event) {
  if (!locked.value && props.active) emit("update:modelValue", (event.target as HTMLTextAreaElement).value);
}
async function copyText() {
  try {
    if (props.writeClipboardText) await props.writeClipboardText(props.modelValue);
    else await navigator.clipboard.writeText(props.modelValue);
  } catch (cause) { error.value = cause instanceof Error ? cause.message : "复制失败，请在原文中选择并复制"; }
}
</script>

<style scoped lang="scss">
.nodeMarkdownEditor {
  display: flex; flex-direction: column; width: 100%; height: 100%; min-height: 0; overflow: hidden;
  .editorToolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; padding: 4px 0 8px; flex-shrink: 0;
    .toolbarGroup { display: flex; align-items: center; gap: 2px;
      + .toolbarGroup { margin-left: 4px; padding-left: 8px; border-left: 1px solid var(--el-border-color-lighter); }
      .toolButton { width: 30px; height: 30px; margin-left: 0; padding: 0; border-radius: 6px;
        &.active { color: var(--el-color-primary); background: var(--el-color-primary-light-9); }
      }
    }
    .toolbarSpacer { flex: 1; }
  }
  .editorError { flex-shrink: 0; margin: 0 0 6px; color: var(--el-color-danger); }
  .sourceEditor { flex: 1; min-height: 0; width: 100%; box-sizing: border-box; resize: none; padding: 12px; border: 1px solid var(--el-border-color); color: var(--el-text-color-primary); background: var(--el-bg-color); font: 14px/1.8 Consolas, monospace; }
  .richHost { flex: 1; min-height: 0; overflow: auto; border: 1px solid var(--el-border-color); overscroll-behavior: contain;
    :deep(.ProseMirror) { min-height: 180px; padding: 12px 16px; outline: none; white-space: pre-wrap; word-break: break-word; }
    :deep(.ProseMirror-selectednode) { outline: 2px solid var(--el-color-primary); }
  }
  .editorHint { flex-shrink: 0; margin: 6px 0 0; color: var(--el-text-color-secondary); font-size: 11px; }
  &.compact {
    .richHost { border: 0; :deep(.ProseMirror) { min-height: 100%; padding: 14px 16px; font-size: 14px; line-height: 1.5; } }
    .sourceEditor { padding: 14px 16px; border: 0; background: transparent; }
    .editorHint, .editorError { padding: 0 12px; }
  }
}
.compactToolbar { display: flex; align-items: center; gap: 1px; padding: 4px; border: 1px solid var(--el-border-color-lighter); border-radius: 12px; background: var(--el-bg-color-overlay); box-shadow: 0 4px 16px #0002;
  :deep(.el-button) { height: 30px; min-width: 36px; padding: 0 8px; margin: 0; border-radius: 7px; &.paragraphButton { min-width: 80px; } &.active { background: var(--el-fill-color-darker); } }
}
.paragraphOptions { display: grid; gap: 2px; button { display: flex; justify-content: space-between; border: 0; border-radius: 6px; padding: 8px 10px; font: inherit; color: var(--el-text-color-primary); background: transparent; text-align: left; cursor: pointer; &:hover, &[aria-pressed="true"] { background: var(--el-fill-color); } } }
.editorExtra { display: grid; :deep(.el-button) { justify-content: flex-start; margin: 0; } }
</style>

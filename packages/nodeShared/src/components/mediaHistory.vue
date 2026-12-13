<template>
  <el-popover v-if="compact && mediaType !== 'video'" v-model:visible="compactVisible" trigger="click" placement="right-start" :width="mediaType === 'image' ? 244 : 280" :disabled="disabled" :showArrow="false">
    <template #reference><el-button :icon="IconHistory" :disabled="disabled" text title="历史记录" aria-label="历史记录">历史记录</el-button></template>
    <div v-loading="loading" class="compactHistory nodrag nopan nowheel" @pointerdown.stop @mousedown.stop @dblclick.stop @keydown.stop @wheel.stop>
      <header>
        <strong>节点历史</strong>
        <el-button text size="small" :disabled="loading || !items.length" title="查看全部" aria-label="查看全部历史记录" @click="showAll">{{ items.length }} 条 ›</el-button>
      </header>
      <p v-if="loadError" role="alert">{{ loadError }}</p><p v-else-if="!loading && !items.length">暂无历史记录</p>
      <div v-if="items.length" class="compactList">
        <button v-for="item in compactItems" :key="item.url" type="button" :class="{ selected: selected?.url === item.url }"
          :aria-pressed="selected?.url === item.url" :title="item.url" @click="selected = item">
          <mediaHistoryThumbnail v-if="mediaType === 'image'" :file="item" />
          <icon-music v-else :size="23" aria-hidden="true" />
          <span class="compactName">{{ compactName(item) }}</span>
          <span v-if="item.url === currentPath" class="currentLabel">当前</span>
        </button>
      </div>
      <div v-if="selected && (mediaType === 'audio' || !isCurrent)" class="compactPreview" v-loading="!previewReady && !previewError"><span v-if="previewError" role="alert">{{ previewError }}</span><audio v-else-if="mediaSrc && mediaType === 'audio'" ref="compactAudio" :src="mediaSrc" controls preload="auto" aria-label="所选历史音频试听" @loadeddata="readPreview" @error="previewFailed" /><img v-else-if="mediaSrc" :src="mediaSrc" alt="所选历史图片预览" @load="readPreview" @error="previewFailed" /></div>
      <footer v-if="selected && !isCurrent"><el-button size="small" :disabled="disabled || loading || !selected || !previewUrl || !previewReady || !!previewError" @click="selectOutput">设为当前</el-button></footer>
    </div>
  </el-popover>
  <el-button v-else :icon="IconHistory" :disabled="disabled" text title="历史记录" aria-label="历史记录" @click.stop="visible = true">历史记录</el-button>
  <el-dialog v-model="visible" :title="`${mediaType === 'image' ? '图片' : mediaType === 'audio' ? '音频' : '视频'}历史记录`" width="min(760px, calc(100vw - 32px))" appendToBody destroyOnClose>
    <div v-loading="loading" class="mediaHistory nodrag nopan nowheel" @pointerdown.stop @mousedown.stop @dblclick.stop @keydown.stop>
      <el-alert v-if="loadError" :title="loadError" type="error" :closable="false" />
      <el-empty v-else-if="!loading && !items.length" description="暂无历史记录" />
      <template v-else-if="items.length">
        <div class="historyContent">
          <div class="historyList" aria-label="历史文件">
            <button
              v-for="item in pageItems"
              :key="item.url"
              type="button"
              class="historyItem"
              :class="{ selected: selected?.url === item.url }"
              :aria-pressed="selected?.url === item.url"
              :title="item.url"
              @click="selected = item">
              <span class="fileName">{{ item.url.split('/').at(-1) }}</span>
              <span v-if="item.url === current?.url.replaceAll('\\', '/')" class="currentLabel">当前结果</span>
            </button>
          </div>
          <div class="historyPreview" v-loading="!!selected && !previewReady && !previewError" :aria-busy="preparingPreview">
            <el-alert v-if="previewError" :title="previewError" type="error" :closable="false" />
            <img v-else-if="mediaSrc && mediaType === 'image'" :src="mediaSrc" alt="历史图片预览" @load="readPreview" @error="previewFailed" />
            <audio v-else-if="mediaSrc && mediaType === 'audio'" ref="fullAudio" :src="mediaSrc" controls preload="auto" aria-label="历史音频试听" @loadeddata="readPreview" @error="previewFailed" />
            <video v-else-if="mediaSrc" :src="mediaSrc" controls playsinline preload="auto" aria-label="历史视频预览" @loadeddata="readPreview" @error="previewFailed" />
          </div>
        </div>
        <el-pagination v-model:currentPage="page" :pageSize="pageSize" :total="items.length" layout="prev, pager, next" hideOnSinglePage />
      </template>
    </div>
    <template #footer>
      <el-button @click="visible = false">关闭</el-button>
      <el-button type="primary" :disabled="disabled || loading || !selected || !previewUrl || !previewReady || !!previewError" @click="selectOutput">设为当前结果</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useNode } from "@vue-flow/core";
import { ElAlert, ElButton, ElDialog, ElEmpty, ElLoading, ElPagination, ElPopover } from "element-plus";
import { IconHistory, IconMusic } from "@tabler/icons-vue";
import { useNodeFiles } from "@toonflow/nodes-scaffold/workspaceFiles";
import type { NodeMediaValue } from "@toonflow/nodes-scaffold/values";
import { useMediaPreview } from "../mediaPreview";
import { getMediaMimeType } from "../mediaTypes";
import mediaHistoryThumbnail from "./mediaHistoryThumbnail.vue";

const props = defineProps<{ mediaType: "image" | "video" | "audio"; current?: NodeMediaValue; disabled?: boolean; compact?: boolean }>();
const emit = defineEmits<{ select: [value: NodeMediaValue]; open: [] }>();
const vLoading = ElLoading.directive;
const { id } = useNode();
const files = useNodeFiles();
const visible = ref(false);
const compactVisible = ref(false);
const compactAudio = ref<HTMLAudioElement>();
const fullAudio = ref<HTMLAudioElement>();
const open = computed(() => visible.value || compactVisible.value);
const loading = ref(false);
const loadError = ref("");
const previewReadError = ref("");
const previewReady = ref(false);
const items = ref<NodeMediaValue[]>([]);
const selected = ref<NodeMediaValue>();
watch([compactVisible, visible, selected], () => { compactAudio.value?.pause(); fullAudio.value?.pause(); });
const page = ref(1);
const pageSize = 20;
const pageItems = computed(() => items.value.slice((page.value - 1) * pageSize, page.value * pageSize));
const currentPath = computed(() => props.current?.url.replaceAll("\\", "/"));
const isCurrent = computed(() => !!selected.value && selected.value.url === currentPath.value);
function compactName(item: NodeMediaValue) {
  const name = item.url.split("/").at(-1) ?? "";
  if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}\.[a-z\d]+$/i.test(name)) return name;
  const index = String(items.value.indexOf(item) + 1).padStart(2, "0");
  return `${props.mediaType === "audio" ? "音频" : "图片"} ${index} · ${name.split(".").at(-1)?.toUpperCase()}`;
}
const compactItems = computed(() => {
  const current = items.value.find(item => item.url === currentPath.value);
  return [current, ...items.value.filter(item => item !== current)].filter((item): item is NodeMediaValue => !!item).slice(0, 6);
});
const previewFile = computed(() => open.value && !(compactVisible.value && !visible.value && props.mediaType === "image" && isCurrent.value) ? selected.value : undefined);
watch(previewFile, () => { previewReadError.value = ""; }, { flush: "sync" });
// ACT: 目录列表仅保存路径，每页显示 20 条，只读取选中文件；海量目录需服务端分页时再扩展 list。
const previewUrl = files.useFileUrl(previewFile, () => { previewReadError.value = "历史文件读取失败，文件可能已被移动或删除"; });
const { src: mediaSrc, preparing: preparingPreview, error: mediaError, handleError, handleLoaded } = useMediaPreview(previewUrl, () => props.mediaType);
const previewError = computed(() => previewReadError.value || mediaError.value);
watch([previewFile, mediaSrc], () => { previewReady.value = false; }, { flush: "sync" });

watch(() => props.disabled, disabled => { if (disabled) { visible.value = false; compactVisible.value = false; } });
watch(open, async (open, _previous, onCleanup) => {
  let cancelled = false;
  onCleanup(() => { cancelled = true; });
  items.value = [];
  selected.value = undefined;
  loadError.value = "";
  page.value = 1;
  if (!open) return;
  emit("open");
  loading.value = true;
  try {
    const { entries } = await files.getWorkspaceFiles().list(`assets/${id}`).catch((error: { response?: { data?: { data?: { code?: string } } } }) => {
      if (error.response?.data?.data?.code !== "ENOENT") throw error;
      return { entries: [] };
    });
    if (cancelled) return;
    const results = new Map<string, NodeMediaValue>();
    for (const entry of entries) {
      const mimeType = getMediaMimeType({ name: entry.name, type: "" });
      if (entry.type === "file" && mimeType?.startsWith(`${props.mediaType}/`)) {
        const url = entry.path.replaceAll("\\", "/");
        results.set(url, { url, mimeType });
      }
    }
    // ACT: 副本使用新 ID，但当前结果仍可能引用原节点文件；只补当前结果，不继承原目录的全部历史。
    const current = props.current && { ...props.current, url: props.current.url.replaceAll("\\", "/") };
    if (current) results.set(current.url, current);
    items.value = [...results.values()].sort((left, right) => left.url.localeCompare(right.url, "zh-CN", { numeric: true }));
    selected.value = current ?? items.value[0];
    page.value = Math.floor(Math.max(0, items.value.findIndex(item => item.url === selected.value?.url)) / pageSize) + 1;
  } catch (error) {
    if (!cancelled) {
      const message = (error as { response?: { data?: { message?: string } } })?.response?.data?.message;
      loadError.value = message || (error instanceof Error ? error.message : "历史记录读取失败");
    }
  } finally {
    if (!cancelled) loading.value = false;
  }
});

function readPreview(event: Event) {
  previewReady.value = handleLoaded(event);
}

function previewFailed(event: Event) {
  previewReady.value = false;
  handleError(event);
}

function selectOutput() {
  if (props.disabled || loading.value || !selected.value || !previewUrl.value || !previewReady.value || previewError.value) return;
  emit("select", { ...selected.value });
  visible.value = false;
  compactVisible.value = false;
}

function showAll() { visible.value = true; compactVisible.value = false; }
</script>

<style scoped lang="scss">
:global(html.dark .compactHistory) { --historyAccent: #36d8f0; }
.compactHistory {
  header, footer { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  header { margin-bottom: 10px; font-size: 12px; span { color: var(--el-text-color-secondary); } }
  p { font-size: 12px; color: var(--el-text-color-secondary); }
  .compactList { display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; max-height: 264px; overflow-y: auto; overflow-x: hidden;
    button { display: flex; align-items: center; gap: 8px; width: 100%; min-width: 0; box-sizing: border-box; padding: 6px; border: 1px solid transparent; border-radius: 8px; background: transparent; color: var(--el-text-color-primary); font: inherit; font-size: 12px; text-align: left; cursor: pointer;
      &:hover { background: var(--el-fill-color); } &.selected { border-color: var(--el-border-color); background: var(--el-fill-color-light); }
      .compactName { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
      .currentLabel { padding: 1px 4px; border-radius: 4px; background: #009bb622; color: var(--historyAccent, #007687); font-size: 11px; }
    }
  }
  .compactPreview { display: grid; place-items: center; min-height: 80px; margin: 10px 0; border-radius: 8px; background: var(--el-fill-color-light); img { display: block; width: 100%; max-height: 150px; object-fit: contain; } audio { width: 100%; min-width: 0; } span { padding: 10px; font-size: 12px; } }
  footer { margin-top: 10px; justify-content: flex-end; }
}
.mediaHistory {
  min-height: 300px;

  .historyContent {
    display: grid;
    grid-template-columns: minmax(140px, 1fr) minmax(0, 2fr);
    gap: 16px;

    .historyList {
      height: 360px;
      overflow: auto;

      .historyItem {
        display: block;
        width: 100%;
        padding: 10px;
        border: 1px solid transparent;
        border-radius: var(--el-border-radius-base);
        background: transparent;
        color: var(--el-text-color-primary);
        font: inherit;
        text-align: left;
        cursor: pointer;

        &:hover { background: var(--el-fill-color-light); }
        &.selected { border-color: var(--el-color-primary); background: var(--el-color-primary-light-9); }
        &:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: -2px; }
        .fileName { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .currentLabel { color: var(--el-color-primary); font-size: 12px; }
      }
    }

    .historyPreview {
      display: grid;
      place-items: center;
      height: 360px;
      min-width: 0;
      background: var(--el-fill-color-light);
      border-radius: var(--el-border-radius-base);

      img, video, audio { width: 100%; max-height: 360px; object-fit: contain; }
    }
  }

  .el-pagination { justify-content: center; margin-top: 16px; }
}
</style>

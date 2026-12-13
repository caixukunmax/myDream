<template>
  <section class="projectList" aria-labelledby="projectListTitle">
    <div class="projectListHeader">
      <h2 id="projectListTitle" class="projectListTitle">
        <button v-if="!root" type="button" @click="navigate('all')">全部项目</button>
        <icon-chevron-right v-if="!root" :size="15" />
        <span :title="title">{{ title }}</span>
      </h2>
      <div class="tools">
        <el-input v-model="query" class="projectSearch" placeholder="搜索项目" aria-label="搜索项目" clearable :prefixIcon="IconSearch" />
        <button v-if="root" class="tool" type="button" @click="navigate('trash')"><icon-archive :size="15" />回收站</button>
        <button v-if="root" class="tool" type="button" :disabled="disabled" @click="createFolder"><icon-folder-plus :size="15" />新建文件夹</button>
        <el-dropdown v-if="root" trigger="click" :showArrow="false" placement="bottom-end" popperClass="localProjectMenu">
          <button type="button" class="tool" aria-label="更多项目操作" title="更多项目操作"><icon-dots :size="16" /></button>
          <template #dropdown><el-dropdown-menu>
            <el-dropdown-item :disabled="disabled" @click="emit('browse')">打开本地项目</el-dropdown-item>
            <el-dropdown-item @click="navigate('favorites')">我的收藏</el-dropdown-item>
          </el-dropdown-menu></template>
        </el-dropdown>
      </div>
    </div>
    <div class="projectItems">
      <projectLaunchCard v-if="root && !keyword" :disabled="disabled" :loading="loading" @create="emit('create')" />
      <button v-if="root && favoriteCount && !keyword" type="button" class="groupCard" @click="navigate('favorites')">
        <span class="groupCover favorite"><icon-star-filled :size="33" /></span>
        <span class="groupName">我的收藏</span><span class="count">{{ favoriteCount }} 个项目</span>
      </button>
      <article v-for="folder in folders" :key="'folder:' + folder" class="folderItem">
        <button type="button" class="groupCard" :title="folder" @click="navigate('folder', folder)">
          <span class="groupCover"><icon-folder-filled :size="50" /></span>
          <span class="groupName">{{ folder }}</span><span class="count">{{ counts.get(folder) || 0 }} 个项目</span>
        </button>
        <el-dropdown class="folderActions" trigger="click" placement="bottom-end" :showArrow="false" popperClass="localProjectMenu">
          <button class="folderMore" type="button" :aria-label="folder + ' 文件夹操作'"><icon-dots :size="17" /></button>
          <template #dropdown><el-dropdown-menu>
            <el-dropdown-item @click="navigate('folder', folder)">打开</el-dropdown-item>
            <el-dropdown-item @click="editProjectFolder(folder)">重命名</el-dropdown-item>
            <el-dropdown-item @click="removeFolder(folder)">删除文件夹</el-dropdown-item>
          </el-dropdown-menu></template>
        </el-dropdown>
      </article>
      <localProjectCard v-for="project in sortedProjects" :key="project.directory" :project="project" :disabled="disabled" :removed="view === 'trash'"
        allowExport :exportBusy="!!exportingDirectory" :exporting="exportingDirectory === project.directory" @open="emit('open', $event)" @export="exportProject" />
    </div>
    <el-empty v-if="(!root || keyword) && !sortedProjects.length && !folders.length"
      :description="keyword ? '没有找到符合条件的项目' : view === 'trash' ? '回收站为空' : view === 'favorites' ? '暂无收藏项目' : '文件夹为空，可从项目菜单移入项目'" />
  </section>
</template>

<script setup lang="ts">
import { translate } from "@toonflow/i18n/vue";
import axios from "axios";
import { computed, onUnmounted, ref, watch } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import { IconArchive, IconChevronRight, IconDots, IconFolderFilled, IconFolderPlus, IconSearch, IconStarFilled } from "@tabler/icons-vue";
import { editProjectFolder } from "@/lib/projectActions";
import { useWorkspaceStore, type Project } from "@/stores/workspace";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import saveFile from "@/lib/saveFile";
import localProjectCard from "./localProjectCard.vue";
import projectLaunchCard from "./projectLaunchCard.vue";

const props = defineProps<{ disabled: boolean; loading: boolean }>();
const emit = defineEmits<{ create: []; browse: []; open: [project: Project] }>();
const workspaceStore = useWorkspaceStore();
const pageLifetime = new AbortController();
const exportingDirectory = ref("");

type ProjectView = "all" | "favorites" | "folder" | "trash";
const view = ref<ProjectView>("all");
const root = computed(() => view.value === "all");
const selectedFolder = ref("");
const query = ref("");
const keyword = computed(() => query.value.trim().toLocaleLowerCase());
const title = computed(() => ({ all: "全部项目", favorites: "我的收藏", trash: "回收站", folder: selectedFolder.value })[view.value]);
const favoriteCount = computed(() => workspaceStore.projectList.filter(p => workspaceStore.projectDetails[p.directory]?.favorite).length);
const counts = computed(() => {
  const result = new Map<string, number>();
  for (const project of workspaceStore.projectList) {
    const folder = workspaceStore.projectDetails[project.directory]?.folder;
    if (folder) result.set(folder, (result.get(folder) || 0) + 1);
  }
  return result;
});
const folders = computed(() => root.value ? workspaceStore.projectFolders.filter(name => name.toLocaleLowerCase().includes(keyword.value)) : []);
function navigate(next: ProjectView, folder = "") {
  view.value = next;
  selectedFolder.value = folder;
  query.value = "";
}
watch(() => workspaceStore.projectFolders, names => {
  if (view.value === "folder" && !names.includes(selectedFolder.value)) navigate("all");
});
async function createFolder() {
  if (await editProjectFolder()) query.value = "";
}
async function removeFolder(folder: string) {
  const confirmed = await ElMessageBox.confirm(`删除文件夹“${folder}”？其中的项目将回到全部项目，磁盘文件保持不变。`, "删除文件夹", {
    confirmButtonText: "删除文件夹", cancelButtonText: "取消", type: "warning",
  }).then(() => true, () => false);
  if (confirmed) workspaceStore.changeFolder(folder, "");
}
const sortedProjects = computed(() => {
  const source = view.value === "trash" ? workspaceStore.removedProjects : workspaceStore.projectList;
  const result = source.filter(project => {
    const details = workspaceStore.projectDetails[project.directory];
    if (view.value === "favorites" && !details?.favorite) return false;
    if (view.value === "folder" && details?.folder !== selectedFolder.value) return false;
    if (root.value && !keyword.value && details?.folder) return false;
    return !keyword.value || project.name.toLocaleLowerCase().includes(keyword.value);
  });
  return view.value === "trash" ? result : result.sort((left, right) => right.lastOpenedAt - left.lastOpenedAt);
});

onUnmounted(() => pageLifetime.abort());

async function exportProject(project: Project) {
  if (props.disabled || exportingDirectory.value) return;
  const directory = project.directory;
  exportingDirectory.value = directory;
  try {
    let name = project.name.replace(/[<>:"/\\|?*\x00-\x1f\x7f-\x9f]/g, "_").slice(0, 120).replace(/[. ]+$/, "");
    if (!name || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) name = "Toonflow";
    await workspaceStore.flushProject();
    const files = useWorkspaceFiles(directory);
    await saveFile(() => files.exportZip(pageLifetime.signal), `${name}.zip`);
  } catch (error) {
    if (pageLifetime.signal.aborted) return;
    let message = error instanceof Error ? error.message : translate("导出项目失败，请重试");
    if (axios.isAxiosError(error)) {
      const data = error.response?.data instanceof Blob
        ? await error.response.data.text().then(JSON.parse).catch(() => null) : error.response?.data;
      if (typeof data?.message === "string") message = data.message;
    }
    ElMessage.error(message);
  } finally { exportingDirectory.value = ""; }
}
</script>

<style lang="scss" scoped>
.projectList {
  max-width: 1440px;
  container-type: inline-size;
  margin: -8px auto 0;
  button { border: 0; padding: 0; color: inherit; cursor: pointer; background: none; font: inherit;
    &:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 2px; }
    &:disabled { opacity: .55; cursor: wait; }
  }
  .projectListHeader {
    display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 32px; flex-wrap: wrap;
    .projectListTitle {
      display: flex; align-items: center; gap: 6px; font-size: 16px; line-height: 24px; margin: 0 0 0 8px; font-weight: 600; min-width: 0;
      button, svg { flex: none; color: var(--el-text-color-secondary); }
      button:hover { color: var(--el-text-color-primary); }
      span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    }
    .tools {
      display: flex; align-items: center; flex-wrap: wrap; gap: 8px; max-width: 100%;
      .projectSearch { width: 200px; --el-input-bg-color: var(--el-fill-color-light); --el-input-border-radius: 8px; font-size: 13px;
        :deep(.el-input__wrapper:not(.is-focus)) { box-shadow: none; }
      }
      .tool { height: 32px; border-radius: 8px; padding: 0 12px; display: flex; align-items: center; gap: 5px; background: var(--el-fill-color); font-size: 13px;
        &:hover { background: var(--el-fill-color-darker); }
      }
    }
  }
  .projectItems {
    display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 24px 16px;
    @container (max-width: 1000px) { grid-template-columns: repeat(4, minmax(0, 1fr)); }
    @container (max-width: 800px) { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    @container (max-width: 590px) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    @container (max-width: 360px) { grid-template-columns: 1fr; }
    .groupCard {
      display: block; width: 100%; min-width: 0; text-align: start; border-radius: 10px;
      .groupCover {
        display: grid; place-items: center; width: 100%; aspect-ratio: 16 / 9; border-radius: 10px; color: var(--el-text-color-secondary);
        background: var(--el-fill-color-light); border: 1px solid var(--el-border-color-lighter); box-sizing: border-box;
        &.favorite { color: #f6c550; }
      }
      &:hover .groupCover { border-color: var(--el-text-color-secondary); }
      .groupName, .count { display: block; margin-inline: 8px 34px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .groupName { margin-top: 9px; font-size: 14px; font-weight: 600; line-height: 20px; }
      .count { margin-top: 3px; font-size: 12px; line-height: 18px; color: var(--el-text-color-secondary); }
    }
    .folderItem {
      position: relative; min-width: 0;
      .folderActions {
        position: absolute; bottom: 18px; inset-inline-end: 8px; opacity: 0;
        .folderMore { width: 24px; height: 24px; display: grid; place-items: center; border-radius: 7px;
          &:hover, &[aria-expanded="true"] { background: var(--el-fill-color); }
        }
      }
      &:hover .folderActions, &:focus-within .folderActions, .folderActions:has([aria-expanded="true"]) { opacity: 1; }
      @media (hover: none), (any-pointer: coarse) { .folderActions { opacity: 1; } }
    }
  }
}
</style>

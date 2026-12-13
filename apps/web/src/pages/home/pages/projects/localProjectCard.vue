<template>
  <article class="localProjectCard" :class="{ menuVisible, projectView: allowExport }">
    <button type="button" class="entry" :disabled="blocked" :title="project.directory" :aria-label="(removed ? '还原项目 ' : '打开项目 ') + project.name" @click="removed ? restore() : emit('open', project)">
      <img v-if="details?.cover" class="cover" :src="details.cover" alt="" draggable="false" />
      <projectCover v-else class="cover" :directory="project.directory" :imagePlaceholder="allowExport" />
      <span class="info">
        <span class="titleLine">
          <span class="name" :title="project.name">{{ project.name }}</span>
        </span>
        <span class="date" :title="opened.toLocaleString()">{{ date }}<span v-if="details?.folder"> · {{ details.folder }}</span></span>
      </span>
    </button>
    <button v-if="removed" class="restore" type="button" :disabled="blocked" @click="restore">还原</button>
    <button v-else class="star" type="button" :class="{ selected: details?.favorite }" :aria-pressed="!!details?.favorite" :disabled="blocked"
      :title="details?.favorite ? '取消收藏' : '收藏'" :aria-label="(details?.favorite ? '取消收藏 ' : '收藏 ') + project.name" @click="run('favorite')">
      <icon-star-filled v-if="details?.favorite" :size="15" /><icon-star v-else :size="15" />
    </button>
    <el-dropdown v-if="!removed" ref="menu" class="actions" trigger="click" :placement="allowExport ? 'bottom-end' : 'top-end'" :showArrow="false" :offset="6" :hideOnClick="false"
      popperClass="localProjectMenu" :disabled="blocked" @visibleChange="onVisibility" @command="run">
      <button type="button" class="more" :disabled="blocked" :aria-label="project.name + ' 的更多操作'" title="更多操作">
        <icon-loader-2 v-if="working || exporting" class="isLoading" :size="16" />
        <icon-dots v-else :size="19" />
      </button>
      <template #dropdown>
        <el-dropdown-menu :aria-label="project.name">
          <template v-if="foldersVisible">
            <el-dropdown-item command="back"><icon-chevron-left :size="14" />返回</el-dropdown-item>
            <el-dropdown-item command="newFolder">新建文件夹</el-dropdown-item>
            <el-dropdown-item v-if="details?.folder" command="ungroup">移出文件夹</el-dropdown-item>
            <el-dropdown-item v-for="folder in store.projectFolders" :key="folder" :command="{ folder }" :disabled="folder === details?.folder">
              <span class="folderName" :title="folder">{{ folder }}</span>
            </el-dropdown-item>
          </template>
          <template v-else>
            <el-dropdown-item command="open">打开</el-dropdown-item>
            <el-dropdown-item command="favorite">{{ details?.favorite ? '取消收藏' : '收藏' }}</el-dropdown-item>
            <el-dropdown-item command="rename">重命名</el-dropdown-item>
            <el-dropdown-item command="cover">修改封面</el-dropdown-item>
            <el-dropdown-item v-if="details?.cover" command="reset">恢复默认封面</el-dropdown-item>
            <el-dropdown-item command="copy">创建副本</el-dropdown-item>
            <el-dropdown-item command="folders">
              <el-popover v-if="menuVisible" trigger="hover" placement="right-start" :showArrow="false" :offset="6" :width="150" :showAfter="100" :hideAfter="220" popperClass="localProjectMenu">
                <template #reference>
                  <span class="folderTrigger">移动至文件夹<icon-chevron-right class="arrow" :size="14" /></span>
                </template>
                <div class="folderTargets" @click.stop>
                  <button v-if="details?.folder" type="button" @click="run('ungroup')">移出文件夹</button>
                  <button v-for="folder in store.projectFolders" :key="folder" type="button" :disabled="folder === details?.folder" :title="folder" @click="run({ folder })">{{ folder }}</button>
                  <span v-if="!store.projectFolders.length">暂无文件夹</span>
                  <button type="button" @click="run('newFolder')">新建文件夹</button>
                </div>
              </el-popover>
              <span v-else class="folderTrigger">移动至文件夹<icon-chevron-right class="arrow" :size="14" /></span>
            </el-dropdown-item>
            <el-dropdown-item v-if="allowExport" command="export" :disabled="exportBusy">打包导出 ZIP</el-dropdown-item>
            <el-dropdown-item command="remove" title="仅移入本地回收站，保留磁盘文件">移至回收站</el-dropdown-item>
          </template>
        </el-dropdown-menu>
      </template>
    </el-dropdown>
    <input ref="picker" type="file" accept="image/png,image/jpeg,image/webp" hidden @change="changeCover" />
  </article>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { ElMessage, ElMessageBox, type DropdownInstance } from "element-plus";
import { IconChevronLeft, IconChevronRight, IconDots, IconLoader2, IconStar, IconStarFilled } from "@tabler/icons-vue";
import { useWorkspaceStore, type Project } from "@/stores/workspace";
import { copyProject, editProjectFolder, renameProject } from "@/lib/projectActions";
import projectCover from "./projectCover.vue";

const props = defineProps<{ project: Project; disabled: boolean; allowExport?: boolean; removed?: boolean; exporting?: boolean; exportBusy?: boolean }>();
const emit = defineEmits<{ open: [project: Project]; export: [project: Project] }>();
const store = useWorkspaceStore();
const details = computed(() => store.projectDetails[props.project.directory]);
const opened = computed(() => new Date(props.project.lastOpenedAt));
const date = computed(() => [opened.value.getFullYear(), opened.value.getMonth() + 1, opened.value.getDate()].map(value => String(value).padStart(2, "0")).join("-"));
const menu = ref<DropdownInstance>();
const picker = ref<HTMLInputElement>();
const menuVisible = ref(false), foldersVisible = ref(false), working = ref(false);
const blocked = computed(() => props.disabled || working.value || props.exporting || store.projectOpening);

function restore() {
  store.restoreProject(props.project.directory);
  ElMessage.success("项目已还原");
}

function onVisibility(visible: boolean) {
  menuVisible.value = visible;
  if (!visible) foldersVisible.value = false;
}

async function run(command: string | { folder: string }) {
  if (blocked.value) return;
  if (command === "folders" || command === "back") {
    foldersVisible.value = command === "folders";
    return;
  }
  menu.value?.handleClose();
  const project = props.project;
  const directory = project.directory;
  if (typeof command === "object") return store.updateProjectDetails(directory, command);
  switch (command) {
    case "open": return emit("open", project);
    case "export": return emit("export", project);
    case "favorite": return store.updateProjectDetails(directory, { favorite: !details.value?.favorite });
    case "rename": return renameProject(project);
    case "cover": return picker.value?.click();
    case "reset": return store.updateProjectDetails(directory, { cover: "" });
    case "ungroup": return store.updateProjectDetails(directory, { folder: "" });
    case "newFolder": {
      const folder = await editProjectFolder();
      if (folder) store.updateProjectDetails(directory, { folder });
      return;
    }
    case "copy":
      working.value = true;
      try {
        const copy = await copyProject(project);
        if (details.value?.cover) store.updateProjectDetails(copy.directory, { cover: details.value.cover });
        emit("open", copy);
      } catch (error) { ElMessage.error(error instanceof Error ? error.message : "创建副本失败"); }
      finally { working.value = false; }
      return;
    case "remove": {
      const confirmed = await ElMessageBox.confirm(`将“${project.name}”移至回收站？可在项目页还原，磁盘文件保持不变。`, "移至回收站", {
        confirmButtonText: "移至回收站", cancelButtonText: "取消", type: "warning",
      }).then(() => true, () => false);
      if (confirmed) store.removeProject(directory);
    }
  }
}

async function changeCover() {
  const input = picker.value;
  const file = input?.files?.[0];
  if (!input || !file) return;
  input.value = "";
  if (blocked.value) return;
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 16 * 1024 * 1024) {
    return ElMessage.warning("请选择 16 MB 以内的 JPG、PNG 或 WebP 图片");
  }
  working.value = true;
  let image: ImageBitmap | undefined;
  try {
    image = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 288;
    const context = canvas.getContext("2d");
    if (!context) throw new Error();
    const scale = Math.max(canvas.width / image.width, canvas.height / image.height);
    const width = image.width * scale, height = image.height * scale;
    context.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
    const cover = canvas.toDataURL("image/webp", 0.8);
    if (cover.length > 180000 || !cover.startsWith("data:image/")) throw new Error();
    store.updateProjectDetails(props.project.directory, { cover });
  } catch { ElMessage.error("无法处理这张封面，请换一张图片"); }
  finally { image?.close(); working.value = false; }
}
</script>

<style lang="scss" scoped>
.localProjectCard {
  position: relative;
  min-width: 0;
  .entry {
    display: block;
    width: 100%;
    padding: 0;
    background: none;
    border: 0;
    border-radius: 12px;
    color: var(--el-text-color-primary);
    text-align: start;
    cursor: pointer;
    font: inherit;
    &:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 2px; }
    &:disabled { cursor: wait; }
    .cover {
      display: grid;
      width: 100%;
      aspect-ratio: 16 / 9;
      box-sizing: border-box;
      border-radius: 12px;
      object-fit: cover;
      background: var(--el-fill-color-light);
      border: 1px solid var(--el-border-color-lighter);
      color: var(--el-text-color-placeholder);
      .dark & { background: #1f1f1f; border-color: #313131; color: #666; }
    }
    &:hover .cover { border-color: var(--el-text-color-secondary); }
    .info {
      display: block;
      padding: 9px 34px 0 8px;
      .titleLine { display: flex; gap: 5px; align-items: center; font-size: 14px; font-weight: 600; line-height: 20px;
        svg { flex: none; color: var(--el-color-warning); }
      }
      .name, .date { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .date { margin-top: 3px; color: var(--el-text-color-secondary); line-height: 18px; font-size: 12px; }
    }
  }
  .star, .restore {
    position: absolute; top: 8px; inset-inline-end: 8px; padding: 0 7px; height: 24px; border: 0;
    border-radius: 7px; background: #000a; color: #fff; font: inherit; font-size: 12px; cursor: pointer;
  }
  .star {
    display: grid; place-items: center; width: 24px; padding: 0; opacity: 0;
    &.selected { color: #ffcc55; opacity: 1; }
  }
  &:hover .star, &:focus-within .star, &.menuVisible .star { opacity: 1; }
  &.projectView {
    .actions { bottom: 18px; }
    .entry .cover { border-radius: 10px; }
  }
  .actions {
    position: absolute;
    inset-inline-end: 8px;
    bottom: 8px;
    opacity: 0;
    .more {
      display: grid;
      place-items: center;
      width: 24px;
      height: 24px;
      border: 0;
      padding: 0;
      border-radius: 7px;
      background: transparent;
      color: var(--el-text-color-regular);
      cursor: pointer;
      &:focus-visible { outline: 2px solid var(--el-color-primary); }
    }
  }
  &:hover .actions, &:focus-within .actions, &.menuVisible .actions { opacity: 1; }
  &.menuVisible .more, .actions .more:hover { background: var(--el-fill-color); color: var(--el-text-color-primary); }
  @media (hover: none), (any-pointer: coarse) { .actions, .star { opacity: 1; } }
}
</style>

<style lang="scss">
.el-popper.localProjectMenu {
  padding: 5px;
  border-radius: 12px;
  box-shadow: 0 8px 24px #0003;
  .dark & { background: #353535; border-color: #555; }
  .folderTargets {
    max-height: min(340px, 65vh); overflow-y: auto;
    button, span {
      display: block; width: 100%; border: 0; padding: 0 10px; height: 36px; border-radius: 7px;
      background: transparent; color: var(--el-text-color-secondary); font-size: 13px; text-align: start;
      overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
    }
    button:not(:disabled) { color: var(--el-text-color-primary); cursor: pointer; &:hover { background: var(--el-fill-color); } }
  }
  .el-dropdown-menu {
    width: 138px;
    padding: 0;
    background: transparent;
    .el-dropdown-menu__item {
      height: 36px;
      padding: 0 11px;
      border-radius: 7px;
      font-size: 13px;
      font-weight: 500;
      color: var(--el-text-color-primary);
      &:not(.is-disabled):focus { color: inherit; background: var(--el-fill-color); }
      &.is-disabled { color: var(--el-text-color-disabled); }
      .folderTrigger { display: flex; align-items: center; flex: 1; height: 36px; margin-inline: -11px; padding-inline: 11px; }
      .arrow { margin-inline-start: auto; }
      .folderName { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    }
  }
}
</style>

<template>
  <div class="homePanel">
    <section class="creationActions" aria-label="开始创作">
      <button class="creationCard primaryCard" type="button" :disabled="disabled" :aria-busy="loading" title="选择空文件夹，从空白画布开始" @click="emit('create')">
        <span class="newCanvas"><icon-plus :size="28" aria-hidden="true" /></span>
        新建画布创作
      </button>
      <button class="creationCard" type="button" :disabled="disabled" :aria-busy="loading" title="打开已有本地项目文件夹" @click="emit('browse')">
        <span class="folder" aria-hidden="true"></span>
        打开本地项目
      </button>
    </section>
    <section aria-labelledby="homeProjectsTitle">
      <div class="sectionHeader">
        <h2 id="homeProjectsTitle">最近项目</h2>
        <el-input v-model="query" class="projectSearch" aria-label="搜索本地项目" placeholder="搜索项目" clearable :prefixIcon="IconSearch" />
      </div>
      <div v-if="recentProjects.length" class="previewGrid">
        <localProjectCard v-for="project in recentProjects" :key="project.directory" :project="project" :disabled="disabled" @open="emit('open', $event)" />
      </div>
      <div v-else class="emptyProjects"><icon-folders :size="32" stroke="1.3" aria-hidden="true" /><strong>{{ query.trim() ? '没有找到符合条件的项目' : '你的故事，从第一个项目开始' }}</strong><span>{{ query.trim() ? '试试其他名称或文件夹路径。' : '新建一个项目，或打开已有的本地项目。' }}</span></div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { IconSearch } from "@tabler/icons-vue";
import { useWorkspaceStore, type Project } from "@/stores/workspace";
import localProjectCard from "../projects/localProjectCard.vue";

defineProps<{ disabled: boolean; loading: boolean }>();
const emit = defineEmits<{ create: []; browse: []; open: [project: Project]; }>();
const workspaceStore = useWorkspaceStore();
const query = ref("");
const recentProjects = computed(() => {
  const keyword = query.value.trim().toLocaleLowerCase();
  return [...workspaceStore.projectList]
    .filter(project => !keyword || `${project.name} ${project.directory}`.toLocaleLowerCase().includes(keyword))
    .sort((left, right) => right.lastOpenedAt - left.lastOpenedAt).slice(0, 8);
});
</script>

<style lang="scss" scoped>
.homePanel {
  width: min(1440px, 100%);
  margin-inline: auto;
  container-type: inline-size;

  .creationActions {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 12px;
    margin-bottom: 24px;
    .creationCard {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 14px;
      height: 160px;
      padding: 0;
      border-radius: 20px;
      border: 1px solid var(--el-border-color);
      background: radial-gradient(circle, #8883 1px, transparent 1.2px) center / 18px 18px, linear-gradient(var(--el-fill-color-light), var(--el-fill-color));
      color: var(--el-text-color-primary);
      font: inherit;
      font-size: 16px;
      font-weight: 600;
      cursor: pointer;
      .dark & {
        border-color: #4b4b4b;
        background: linear-gradient(transparent, #313131db), radial-gradient(circle, #ffffff26 1px, transparent 1.2px) center / 18px 18px, #262626;
      }
      &:hover:not(:disabled) { border-color: var(--el-text-color-secondary); filter: brightness(1.08); }
      &:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 2px; }
      &:disabled { opacity: .55; cursor: wait; }
      &.primaryCard { grid-column: span 3; }
      .newCanvas {
        display: grid;
        place-items: center;
        width: 86px;
        height: 50px;
        border-radius: 15px;
        background: linear-gradient(#fff 25%, #e2e2e2);
        color: #111;
        box-shadow: 0 0 28px #ffffff26, 0 3px 8px #0002;
      }
      .folder {
        position: relative;
        width: 56px;
        height: 44px;
        margin: 6px 0 0;
        border-radius: 6px;
        background: linear-gradient(#979797 12%, #c2c2c2 15%);
        box-shadow: 0 6px 12px #0003;
        &::before, &::after { content: ""; position: absolute; }
        &::before { top: -4px; left: 0; width: 23px; height: 8px; background: #979797; border-radius: 6px 8px 0 0; }
        &::after { inset: 9px -1px 0; border-radius: 5px; background: linear-gradient(#e3e3e3, #aaa); transform: perspective(100px) rotateX(-9deg); }
      }
    }
  }
  .sectionHeader {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 12px;
    h2 { margin: 0 0 0 8px; font-size: 16px; font-weight: 600; }
    .projectSearch { width: min(48%, 200px); --el-input-bg-color: transparent; --el-input-border-radius: 8px; font-size: 13px; }
  }
  .previewGrid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 24px 12px; }
  @container (max-width: 900px) {
    .previewGrid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .creationActions { grid-template-columns: 2fr 1fr; .creationCard.primaryCard { grid-column: auto; } }
  }
  @container (max-width: 640px) {
    .previewGrid, .creationActions { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .creationActions .creationCard { height: 130px; font-size: 14px; }
  }
  @container (max-width: 380px) { .previewGrid { grid-template-columns: 1fr; } }
  .emptyProjects { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; min-height: 220px; border: 1px dashed var(--el-border-color-light); border-radius: 16px; color: var(--el-text-color-secondary); strong { color: var(--el-text-color-regular); font-size: 14px; font-weight: 500; } > span { font-size: 12px; text-align: center; } }
}
</style>

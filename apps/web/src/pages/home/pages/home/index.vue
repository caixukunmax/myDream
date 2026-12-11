<template>
  <div class="homePanel">
    <header class="homeHeader"><span class="eyebrow">本地工作台</span><h1>你好，{{ localProfile.nickname }}</h1><p>从一个画面开始，构建你的故事。</p></header>
    <section class="creationActions" aria-label="开始创作">
      <button class="creationCard primaryCard" type="button" :disabled="disabled" :aria-busy="loading" @click="emit('create')">
        <span class="actionIcon"><icon-plus :size="30" stroke="1.5" aria-hidden="true" /></span>
        <span class="actionText"><strong>新建项目</strong><span>选择空文件夹，从空白画布开始</span></span>
        <icon-arrow-up-right class="actionArrow" :size="20" aria-hidden="true" />
      </button>
      <button class="creationCard" type="button" :disabled="disabled" :aria-busy="loading" @click="emit('browse')">
        <span class="actionIcon"><icon-folder-open :size="30" stroke="1.5" aria-hidden="true" /></span>
        <span class="actionText"><strong>打开项目</strong><span>继续已有的本地创作</span></span>
        <icon-arrow-up-right class="actionArrow" :size="20" aria-hidden="true" />
      </button>
    </section>
    <section class="previewSection" aria-labelledby="homeProjectsTitle">
      <div class="sectionHeader">
        <div class="sectionTitle"><h2 id="homeProjectsTitle">最近项目</h2><span>{{ workspaceStore.projectList.length }} 个本地项目</span></div>
        <div class="sectionActions">
          <el-input v-model="query" class="projectSearch" aria-label="搜索本地项目" placeholder="搜索项目" clearable :prefixIcon="IconSearch" />
          <el-button text :disabled="disabled" @click="emit('showSection', 'projects')">全部项目<icon-chevron-right :size="15" aria-hidden="true" /></el-button>
        </div>
      </div>
      <div v-if="recentProjects.length" class="previewGrid"><projectCard v-for="project in recentProjects" :key="project.directory" :project="project" :disabled="disabled" @select="emit('open', project)" /></div>
      <div v-else class="emptyProjects"><icon-folders :size="32" stroke="1.3" aria-hidden="true" /><strong>{{ query.trim() ? '没有找到符合条件的项目' : '你的故事，从第一个项目开始' }}</strong><span>{{ query.trim() ? '试试其他名称或文件夹路径。' : '新建一个项目，或打开已有的本地项目。' }}</span></div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { IconSearch } from "@tabler/icons-vue";
import { localProfile } from "@/stores/localProfile";
import { useWorkspaceStore, type Project } from "@/stores/workspace";
import projectCard from "../projects/projectCard.vue";

defineProps<{ disabled: boolean; loading: boolean }>();
const emit = defineEmits<{ create: []; browse: []; open: [project: Project]; showSection: [section: string] }>();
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
  width: min(1320px, 100%); margin: 0 auto; padding: 36px 32px 48px; box-sizing: border-box;
  .homeHeader { margin-bottom: 28px; .eyebrow { color: var(--el-text-color-secondary); font-size: 12px; } h1 { margin: 10px 0; font-size: clamp(24px, 2.4vw, 32px); font-weight: 600; letter-spacing: -0.6px; overflow-wrap: anywhere; } p { margin: 0; color: var(--el-text-color-secondary); font-size: 13px; } }
  .creationActions { display: grid; grid-template-columns: 1.5fr 1fr; gap: 16px; margin-bottom: 38px;
    .creationCard { display: flex; align-items: center; position: relative; min-height: 156px; padding: 28px; gap: 20px; overflow: hidden; border: 1px solid var(--el-border-color-light); border-radius: 18px; background: var(--el-fill-color-extra-light); color: var(--el-text-color-primary); text-align: start; font: inherit; cursor: pointer; transition: border-color 150ms, background 150ms;
      &:hover { border-color: var(--el-color-primary-light-5); background: var(--el-fill-color-light); }
      &:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 3px; }
      &:disabled { opacity: 0.55; cursor: wait; }
      .actionIcon { display: grid; place-items: center; width: 56px; height: 56px; flex-shrink: 0; border: 1px solid var(--el-border-color-light); border-radius: 16px; background: var(--el-bg-color-overlay); }
      .actionText { display: flex; flex-direction: column; gap: 8px; strong { font-size: 17px; font-weight: 600; } > span { color: var(--el-text-color-secondary); font-size: 12px; line-height: 1.7; } }
      .actionArrow { margin-inline-start: auto; flex-shrink: 0; color: var(--el-text-color-placeholder); }
      &.primaryCard { background: radial-gradient(ellipse at top right, color-mix(in srgb, var(--el-color-primary) 12%, transparent), transparent 70%), var(--el-fill-color-extra-light); .actionIcon { background: var(--el-text-color-primary); color: var(--el-bg-color); border-color: transparent; } }
    }
  }
  .sectionHeader { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 16px; margin-bottom: 20px;
    .sectionTitle { display: flex; align-items: baseline; gap: 12px; h2 { margin: 0; font-size: 18px; font-weight: 600; } > span { font-size: 12px; color: var(--el-text-color-secondary); } }
    .sectionActions { display: flex; align-items: center; gap: 10px; .projectSearch { width: 200px; } }
  }
  .previewGrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 220px), 1fr)); gap: 20px; }
  .emptyProjects { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; min-height: 220px; border: 1px dashed var(--el-border-color-light); border-radius: 16px; color: var(--el-text-color-secondary); strong { color: var(--el-text-color-regular); font-size: 14px; font-weight: 500; } > span { font-size: 12px; text-align: center; } }
  @media (max-width: 900px) { padding: 28px 20px; .creationActions { grid-template-columns: 1fr; .creationCard { min-height: 122px; padding: 22px; } } }
  @media (prefers-reduced-motion: reduce) { .creationActions .creationCard { transition: none; } }
}
</style>

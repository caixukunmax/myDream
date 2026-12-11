<template>
  <div class="homePanel">
    <section class="creationPanel" aria-label="本地创作">
      <h1>myDream</h1>
      <p>从本地项目开始创作</p>
      <el-button type="primary" size="large" :loading="loading" :disabled="disabled" @click="emit('create')">新建或打开项目</el-button>
    </section>
    <section class="previewSection" aria-labelledby="homeProjectsTitle">
      <div class="sectionHeader">
        <h2 id="homeProjectsTitle">最近项目</h2>
        <el-button text :disabled="disabled" @click="emit('showSection', 'projects')">全部项目</el-button>
      </div>
      <div class="previewGrid">
        <projectLaunchCard :disabled="disabled" :loading="loading" @create="emit('create')" />
        <projectCard v-for="project in recentProjects" :key="project.directory" :project="project" :disabled="disabled" @select="emit('open', project)" />
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useWorkspaceStore, type Project } from "@/stores/workspace";
import projectCard from "../projects/projectCard.vue";
import projectLaunchCard from "../projects/projectLaunchCard.vue";

defineProps<{ disabled: boolean; loading: boolean }>();
const emit = defineEmits<{ create: []; open: [project: Project]; showSection: [section: string] }>();
const workspaceStore = useWorkspaceStore();
const recentProjects = computed(() => [...workspaceStore.projectList].sort((left, right) => right.lastOpenedAt - left.lastOpenedAt).slice(0, 7));
</script>

<style lang="scss" scoped>
.homePanel {
  width: min(1200px, 100%);
  margin: 0 auto;
  padding: 48px 32px;
  box-sizing: border-box;
  .creationPanel {
    padding: 32px 0 56px;
    h1 { margin: 0; font-size: 40px; font-weight: 650; letter-spacing: -1px; }
    p { color: var(--el-text-color-secondary); margin: 12px 0 28px; }
  }
  .sectionHeader { display: flex; align-items: center; justify-content: space-between; margin-bottom: 20px; h2 { margin: 0; font-size: 18px; } }
  .previewGrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 20px; }
}
</style>

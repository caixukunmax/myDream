<template>
  <section class="workspaceTasks" aria-label="项目任务">
    <header class="tasksHeading"><div><h2>项目任务</h2><p>{{ directory }}</p></div><el-button :icon="IconRefresh" :loading="loading" @click="refresh">刷新</el-button></header>
    <section v-if="queue.length" class="engineQueue" aria-label="本机引擎队列"><h3>本机引擎队列 <small>所有本地项目共用</small></h3><div v-for="item in queue" :key="item.id"><span>{{ item.label }}</span><el-tag size="small">{{ item.phase === 'queued' ? '排队中' : '执行中' }}</el-tag></div></section>
    <el-alert v-if="error" :title="error" type="error" :closable="false" showIcon />
    <el-alert v-if="pageData?.unreadable" :title="`本页有 ${pageData.unreadable} 条记录无法读取，原文件已保留`" type="warning" :closable="false" showIcon />
    <div class="taskFilters"><el-input v-model="query" clearable :prefixIcon="IconSearch" placeholder="搜索本页模型、画布或任务 ID" aria-label="搜索任务" /><span>{{ pageData?.total ?? 0 }} 条媒体任务</span></div>
    <el-scrollbar v-loading="loading" class="taskList">
      <article v-for="task in filteredTasks" :key="task.taskId" class="taskCard">
        <div class="taskTitle"><strong>{{ mediaLabels[task.mediaType ?? ''] ?? '媒体' }} · {{ task.modelId || task.taskId }}</strong><el-tag :type="task.state === 'succeeded' ? 'success' : task.state === 'failed' ? 'danger' : 'info'">{{ stateLabel(task) }}</el-tag></div>
        <p>{{ task.canvasPath || '未关联画布' }}<span v-if="task.providerId"> · {{ task.providerId }}</span></p>
        <p class="taskId">{{ task.taskId }}</p>
        <p v-if="task.message" class="taskError">{{ task.message }}</p>
        <footer><time>{{ new Date(task.createdAt).toLocaleString() }}</time><span v-if="task.resultCount">{{ task.resultCount }} 个结果</span><el-button v-if="task.canvasPath && task.nodeId" text type="primary" @click="emit('locate', task.canvasPath!, task.nodeId!)">定位节点</el-button></footer>
      </article>
    </el-scrollbar>
    <footer class="taskFooter"><span>待核对任务请到原节点检查状态</span><el-pagination :currentPage="page" :pageSize="30" :total="pageData?.total ?? 0" :disabled="loading" layout="prev, pager, next" @update:currentPage="changePage" /></footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onScopeDispose, ref, shallowRef, watch } from "vue";
import { IconRefresh, IconSearch } from "@tabler/icons-vue";
import type { MediaTaskPage, MediaTaskSummary } from "@toonflow/server/mediaTasks";
import type { LocalEnginesStatus } from "@toonflow/server/localEngines";
import http from "@/lib/http";
const props = defineProps<{ active: boolean; directory: string }>();
const emit = defineEmits<{ locate: [canvasPath: string, nodeId: string] }>();
const loading = ref(false), error = ref(""), query = ref(""), page = ref(1);
const pageData = shallowRef<MediaTaskPage>(), queue = shallowRef<LocalEnginesStatus["queue"]>([]);
const mediaLabels: Record<string, string> = { image: "图片", video: "视频", audio: "音频" };
const filteredTasks = computed(() => (pageData.value?.items ?? []).filter(task => [task.taskId, task.canvasPath, task.modelId, task.providerId].some(value => value?.toLocaleLowerCase().includes(query.value.trim().toLocaleLowerCase()))));
let controller: AbortController | undefined;
function stateLabel(task: MediaTaskSummary) { return task.state === "running" ? task.active ? "处理中" : "待核对" : ({ interrupted: "已中断", succeeded: "已完成", failed: "失败", cancelled: "已取消" }[task.state]); }
async function refresh() {
  if (!props.active || loading.value) return;
  const request = controller = new AbortController();
  loading.value = true; error.value = "";
  const results = await Promise.allSettled([
    http<MediaTaskPage>({ method: "GET", url: "/api/ai/media/tasks/list", params: { directory: props.directory, offset: (page.value - 1) * 30, limit: 30 }, headers: { "x-toonflow-workspace": "1" }, signal: request.signal }),
    http<LocalEnginesStatus>({ method: "GET", url: "/api/localEngines/status", signal: request.signal }),
  ]);
  if (request.signal.aborted || controller !== request) return;
  const [tasks, engines] = results;
  if (tasks.status === "fulfilled") pageData.value = tasks.value; else error.value = tasks.reason instanceof Error ? tasks.reason.message : "读取任务失败";
  if (engines.status === "fulfilled") queue.value = engines.value.queue; else { queue.value = []; error.value += `${error.value ? '；' : ''}本机引擎队列读取失败`; }
  loading.value = false;
}
function changePage(value: number) { page.value = value; void refresh(); }
watch(() => props.active, active => { if (active) void refresh(); else { controller?.abort(); loading.value = false; } }, { immediate: true });
const timer = setInterval(() => { if (props.active && !document.hidden) void refresh(); }, 5000);
onScopeDispose(() => { controller?.abort(); clearInterval(timer); });
</script>

<style scoped lang="scss">
.workspaceTasks { position: absolute; inset: 12px; display: flex; flex-direction: column; gap: 14px; padding: 20px; box-sizing: border-box; min-height: 0; border: 1px solid var(--el-border-color-lighter); border-radius: 12px; background: var(--el-bg-color);
  .tasksHeading { display: flex; align-items: center; justify-content: space-between; gap: 16px; h2 { margin: 0; font-size: 18px; } p { margin: 6px 0 0; font-size: 12px; color: var(--el-text-color-secondary); overflow-wrap: anywhere; } }
  .engineQueue { h3 { margin: 0 0 8px; font-size: 13px; small { font-weight: 400; color: var(--el-text-color-secondary); } } > div { display: flex; justify-content: space-between; padding: 7px 10px; background: var(--el-fill-color-light); } }
  .taskFilters { display: flex; align-items: center; gap: 12px; .el-input { max-width: 440px; } > span { font-size: 12px; color: var(--el-text-color-secondary); white-space: nowrap; } }
  .taskList { flex: 1; min-height: 0; .taskCard { padding: 14px; margin-bottom: 10px; border: 1px solid var(--el-border-color-lighter); border-radius: 9px; .taskTitle, footer { display: flex; align-items: center; justify-content: space-between; gap: 12px; } strong { font-size: 13px; overflow-wrap: anywhere; } p { margin: 8px 0; font-size: 12px; color: var(--el-text-color-secondary); overflow-wrap: anywhere; } .taskId { font-family: monospace; } .taskError { color: var(--el-color-danger); } footer { font-size: 12px; color: var(--el-text-color-secondary); } } }
  .taskFooter { display: flex; align-items: center; justify-content: space-between; gap: 12px; > span { font-size: 12px; color: var(--el-text-color-secondary); } }
}
</style>

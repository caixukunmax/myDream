<template>
  <section class="libtvSettings" aria-label="LibTV 渠道设置">
    <p v-if="status && !status.cliReady">请先将官方 LibTV CLI 安装到用户目录的 .libtv 文件夹，重新打开设置后再同步。</p>
    <template v-else>
      <div class="syncLine">
        <el-button size="small" :loading="action === 'sync'" :disabled="!!action || !status" @click="run('sync')">同步模型</el-button>
        <span>{{ status?.syncedAt ? '上次同步 ' + new Date(status.syncedAt).toLocaleString() : '同步公开目录，无需登录' }}</span>
      </div>
      <details v-if="status?.skipped.length">
        <summary>未适配 {{ status.skipped.length }} 个模型</summary>
        <p>{{ status.skipped.join('、') }}</p>
      </details>
      <p>生成前请在浏览器授权，并填写专用的 LibTV 项目 ID。生成时，提示词和所选参考图会上传到该项目，按 LibTV 账号计费。停止本地等待不会撤销云端任务。</p>
      <div class="syncLine">
        <el-popconfirm title="打开浏览器，授权 myDream 使用你的 LibTV 账号？" width="260" confirmButtonText="打开授权页" cancelButtonText="取消" @confirm="run('login')">
          <template #reference>
            <el-button size="small" :loading="action === 'login'" :disabled="!!action || !status">网页授权</el-button>
          </template>
        </el-popconfirm>
        <el-input v-model.trim="project" size="small" placeholder="LibTV 项目 ID 或画布链接" aria-label="LibTV 目标项目" :disabled="!!action" clearable />
        <el-button size="small" :disabled="!!action || project === savedProject" :loading="action === 'save'" @click="run('save')">保存项目</el-button>
      </div>
    </template>
    <el-alert v-if="error" type="error" :title="error" :closable="false" />
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { ElMessage } from "element-plus";
import { invalidateNodeModels } from "@toonflow/nodes-scaffold/nodeAi";
import { saveSettings, settings } from "@/stores/settings";
import http from "@/lib/http";

interface Status { cliReady: boolean; syncedAt: string; skipped: string[] }
const savedProject = computed(() => String(settings.value.libtvProjectId ?? ""));
const project = ref(savedProject.value);
const status = ref<Status>();
const action = ref("");
const error = ref("");

onMounted(() => run("status"));
async function run(kind: "sync" | "login" | "save" | "status") {
  if (action.value) return;
  action.value = kind;
  error.value = "";
  try {
    if (kind === "save") {
      let id = project.value;
      if (/^https:\/\//i.test(id)) id = new URL(id).searchParams.get("projectId") ?? id;
      if (id && !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id)) throw new Error("请输入有效的项目 UUID 或包含 projectId 的画布链接");
      await saveSettings(() => ({ libtvProjectId: id }));
      project.value = id;
      ElMessage.success(id ? "目标项目已保存" : "已清除目标项目");
    } else if (kind === "login") {
      await http({ method: "POST", url: "/api/libtv/login", timeout: 220000 });
      ElMessage.success("LibTV 授权成功");
    } else {
      status.value = await http<Status>({ method: kind === "sync" ? "POST" : "GET", url: "/api/libtv/" + kind, timeout: 240000 });
      if (kind === "sync") {
        invalidateNodeModels("media");
        ElMessage.success("LibTV 模型已同步");
      }
    }
  } catch (cause) { error.value = cause instanceof Error ? cause.message : "LibTV 操作失败"; }
  finally { action.value = ""; }
}
</script>

<style scoped lang="scss">
.libtvSettings {
  border-top: 1px solid var(--el-border-color-lighter);
  margin-top: 14px;
  padding-top: 14px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.65;
  .syncLine { display: flex; align-items: center; gap: 12px; }
  p { margin: 10px 0; }
  details { margin-top: 8px; }
  summary { cursor: pointer; }
  .el-alert { margin-top: 10px; }
}
</style>

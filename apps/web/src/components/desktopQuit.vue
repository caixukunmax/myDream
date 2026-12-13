<template>
  <el-dialog
    :key="requestId"
    :modelValue="visible"
    :title="busy ? '有生成任务尚未完成' : `退出 ${appProduct.name}`"
    width="min(420px, 92vw)"
    alignCenter
    appendToBody
    :closeOnClickModal="false"
    :beforeClose="cancel"
    @opened="focusCancel">
    <template v-if="busy">
      <div class="taskSummary">
        <span v-if="active">{{ active }} 个任务进行中</span>
        <span v-if="waiting">{{ waiting }} 个任务等待恢复</span>
        <span v-if="scanning">正在扫描未完成任务…</span>
      </div>
      <p v-if="traySupported">最小化到托盘后，生成和下载会在后台继续。双击桌面快捷方式可重新打开窗口。</p>
      <p>直接退出会停止本地等待，云端可能继续计费。下次启动将自动复查原任务，未取得任务编号的需到渠道核对。</p>
    </template>
    <template v-else>确定要退出 {{ appProduct.name }} 吗？</template>
    <template #footer>
      <el-button v-if="traySupported && !busy" text @click="finish('tray')">最小化到托盘</el-button>
      <el-button ref="cancelButton" @click="cancel">取消</el-button>
      <el-button :type="busy && traySupported ? 'default' : 'primary'" @click="finish(true)">{{ busy ? '退出应用' : '退出' }}</el-button>
      <el-button v-if="traySupported && busy" type="primary" @click="finish('tray')">最小化到托盘</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { appProduct } from "@toonflow/server/product";
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { ElButton, ElDialog, type ButtonInstance } from "element-plus";

type QuitMessage = { type: "confirmQuit"; requestId: string; confirmed: boolean | "tray" } | { type: "quitReady"; ready: boolean } | { type: "quitShown"; requestId: string };
const hostWindow = window as Window & { __electrobunSendToHost?: (message: QuitMessage) => void };
const visible = ref(false);
const active = ref(0);
const waiting = ref(0);
const scanning = ref(false);
const traySupported = ref(false);
const busy = computed(() => !!(active.value || waiting.value || scanning.value));
const requestId = ref("");
const cancelButton = ref<ButtonInstance>();
let pendingRequestId: string | undefined;

function finish(confirmed: boolean | "tray") {
  const pendingId = pendingRequestId;
  if (!pendingId) return;
  pendingRequestId = undefined;
  visible.value = false;
  hostWindow.__electrobunSendToHost?.({ type: "confirmQuit", requestId: pendingId, confirmed });
}

function cancel() { finish(false); }

function focusCancel() {
  if (visible.value) cancelButton.value?.ref?.focus();
}

function confirmQuit(event: Event) {
  const detail: unknown = (event as CustomEvent<unknown>).detail;
  if (!detail || typeof detail !== "object" || !("requestId" in detail) || typeof detail.requestId !== "string" || !detail.requestId.trim()) return;
  if ("cancelled" in detail) {
    if (detail.cancelled === true && detail.requestId === pendingRequestId) finish(false);
    return;
  }
  if (detail.requestId === requestId.value) return;
  if (pendingRequestId) {
    hostWindow.__electrobunSendToHost?.({ type: "confirmQuit", requestId: detail.requestId, confirmed: false });
    return;
  }
  const activity = "activity" in detail && detail.activity && typeof detail.activity === "object" ? detail.activity : {};
  active.value = "active" in activity && typeof activity.active === "number" ? activity.active : 0;
  waiting.value = "waiting" in activity && typeof activity.waiting === "number" ? activity.waiting : 0;
  scanning.value = "scanning" in activity && activity.scanning === true;
  traySupported.value = "traySupported" in detail && detail.traySupported === true;
  requestId.value = detail.requestId;
  pendingRequestId = detail.requestId;
  visible.value = true;
  hostWindow.__electrobunSendToHost?.({ type: "quitShown", requestId: detail.requestId });
}

onMounted(() => {
  window.addEventListener("toonflow:confirm-quit", confirmQuit);
  hostWindow.__electrobunSendToHost?.({ type: "quitReady", ready: true });
});

onBeforeUnmount(() => {
  window.removeEventListener("toonflow:confirm-quit", confirmQuit);
  cancel();
  hostWindow.__electrobunSendToHost?.({ type: "quitReady", ready: false });
});
</script>

<style scoped>
.taskSummary { display: flex; flex-wrap: wrap; gap: 12px; color: var(--el-text-color-primary); font-weight: 600; }
p { margin: 10px 0 0; line-height: 1.6; }
</style>

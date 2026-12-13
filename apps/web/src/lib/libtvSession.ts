import { computed, shallowRef } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import { invalidateNodeModels } from "@toonflow/nodes-scaffold/nodeAi";
import { settings, saveSettings } from "@/stores/settings";
import http from "./http";

type Action = "login" | "sync" | "generate";
interface Entry { attempt: string; url: string }
export interface LibTvStatus extends Partial<Entry> { authorized: boolean; pending: boolean; error: string; catalogReady?: boolean }
const base = "/api/libtv/mcp/";
const enabled = computed(() => !Array.isArray(settings.value.disabledMediaProviders) || !settings.value.disabledMediaProviders.includes("libtvMcp"));
export const libtvProgress = shallowRef<{ text: string; entry?: string; generate: boolean }>();
export const libtvRevision = shallowRef(0);
let current: AbortController | undefined;

export function readLibTvStatus(signal?: AbortSignal) {
  return http<LibTvStatus>({ method: "GET", url: base + "status", signal });
}

export function projectId(value: string) {
  let id = value.trim();
  if (id.startsWith("https://")) id = new URL(id).searchParams.get("projectId") ?? "";
  if (!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id)) throw new Error("请输入项目 UUID 或包含 projectId 的画布链接");
  return id;
}

export function cancelLibTvRequest() {
  current?.abort();
}

export async function logoutLibTv() {
  cancelLibTvRequest();
  await http({ method: "DELETE", url: base + "authorization" });
  libtvRevision.value++;
  invalidateNodeModels("media");
}

export async function cancelLibTvLogin(attempt: string) {
  await http({ method: "POST", url: base + "cancel", data: { attempt } });
  libtvRevision.value++;
}

function delay(signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => { signal.removeEventListener("abort", abort); resolve(); }, 1200);
    function abort() { clearTimeout(timer); reject(signal.reason); }
    signal.addEventListener("abort", abort, { once: true });
  });
}

async function login(status: LibTvStatus, signal: AbortSignal, generate: boolean) {
  libtvProgress.value = { text: "正在打开 LibTV 授权页…", generate };
  const entry = status.pending ? status : await http<Entry>({ method: "POST", url: base + "authorize", timeout: 40000, signal });
  const { attempt, url } = entry;
  if (!attempt || !url || !/^http:\/\/127\.0\.0\.1:\d+\/connect$/.test(url)) throw new Error("LibTV 授权入口尚未就绪，请稍后重试");
  try {
    signal.throwIfAborted();
    libtvProgress.value = { text: "请在浏览器中登录 LibTV 并授权 myDream。", generate, entry: url };
    window.open(url, "_blank", "noopener,noreferrer");
    for (;;) {
      await delay(signal);
      const next = await readLibTvStatus(signal);
      if (next.error) throw new Error(next.error);
      if (next.attempt !== attempt) throw new Error("本次 LibTV 登录已取消或已被替换");
      if (!next.pending && next.authorized) return;
      if (!next.pending) throw new Error("LibTV 登录未完成");
    }
  } finally {
    // 只能取消本次回调，不清除其他窗口后来登录的会话。
    if (signal.aborted && !status.pending) await cancelLibTvLogin(attempt);
  }
}

async function selectProject(signal: AbortSignal) {
  const close = () => ElMessageBox.close();
  signal.throwIfAborted();
  signal.addEventListener("abort", close, { once: true });
  try {
    const answer = await ElMessageBox.prompt("首次使用需要指定已有的 LibTV 项目。素材与视频将写入该项目。", "设置 LibTV 目标项目", {
      inputPlaceholder: "项目 ID 或包含 projectId 的画布链接", confirmButtonText: "保存并继续", cancelButtonText: "取消",
      inputValidator(value) { try { projectId(value || ""); return true; } catch { return "请输入有效项目 ID 或画布链接"; } },
    }).catch(() => null);
    if (!answer || signal.aborted) return false;
    await saveSettings(() => ({ libtvMcpProjectId: projectId(answer.value) }), signal);
    return true;
  } finally { signal.removeEventListener("abort", close); }
}

// 凭据仅由服务端维护。等待发生在任务创建之前，取消时没有可被自动恢复的生成请求。
export async function prepareLibTv(action: Action, caller?: AbortSignal) {
  if (current) throw new Error("已有 LibTV 登录或模型检查正在进行，请稍后重试");
  const generate = action === "generate";
  if (generate && !enabled.value) throw new Error("LibTV MCP 渠道已停用");
  const controller = current = new AbortController();
  const signal = caller ? AbortSignal.any([caller, controller.signal]) : controller.signal;
  const project = settings.value.libtvMcpProjectId;
  const timer = setTimeout(() => { libtvProgress.value ??= { text: "正在检查 LibTV 登录状态…", generate }; }, 700);
  try {
    const state = await http<LibTvStatus>({ method: "POST", url: base + "session", timeout: 90000, signal });
    clearTimeout(timer);
    signal.throwIfAborted();
    if (!state.authorized) await login(state, signal, generate);
    signal.throwIfAborted();
    let result: { count: number; skipped: number } | undefined;
    if (action !== "login" && (!state.catalogReady || action === "sync")) {
      libtvProgress.value = { text: "正在同步 LibTV 视频模型…", generate };
      result = await http<{ count: number; skipped: number }>({ method: "POST", url: base + "sync", timeout: 240000, signal });
      invalidateNodeModels("media");
    }
    signal.throwIfAborted();
    if (generate) {
      if (project !== settings.value.libtvMcpProjectId) throw new Error("目标项目已变化，请确认后重新生成");
      libtvProgress.value = undefined;
      if (!project && !await selectProject(signal)) return;
      if (!enabled.value) throw new Error("LibTV MCP 渠道已停用");
    }
    signal.throwIfAborted();
    return { result };
  } catch (error) {
    if (!signal.aborted) throw error;
  } finally {
    clearTimeout(timer);
    libtvProgress.value = undefined;
    current = undefined;
    libtvRevision.value++;
  }
}

export const libtvVideo = {
  enabled,
  async load() {
    try {
      const ready = await prepareLibTv("sync");
      if (ready?.result) ElMessage.success(`已加载 ${ready.result.count} 个 LibTV 视频模型，请选择模型`);
    } catch (error) {
      ElMessage.error(error instanceof Error ? error.message : "LibTV 模型加载失败");
    }
  },
};

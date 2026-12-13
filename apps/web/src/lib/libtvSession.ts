import { computed, shallowRef } from "vue";
import { ElMessage } from "element-plus";
import { invalidateNodeModels } from "@toonflow/nodes-scaffold/nodeAi";
import { settings } from "@/stores/settings";
import { libtvProviders } from "@toonflow/node-shared/libtvChannel";
import http from "./http";
import { actualPlatform } from "./platform";

type SyncResult = { count: number; skipped: number; counts: { image: number; video: number; audio: number } };
type Action = "login" | "sync" | "generate";
interface Entry { attempt: string; url: string; desktop?: boolean }
export interface LibTvStatus extends Partial<Entry> { authorized: boolean; pending: boolean; error: string; catalogReady?: boolean }
const base = "/api/libtv/mcp/";
export type LibTvMode = "auto" | "mcp" | "cli";
function channelState(value: Record<string, unknown>) {
  const disabled = Array.isArray(value.disabledMediaProviders) ? value.disabledMediaProviders : [];
  const [mcp, cli] = libtvProviders.map(id => !disabled.includes(id));
  // 旧版本只有两个开关，保留原来启用的通道。总开关关闭时单独记住接入方式。
  const saved = value.libtvMode;
  const mode: LibTvMode = mcp && cli ? saved === "auto" ? "auto" : "mcp" : mcp ? "mcp" : cli ? "cli" : saved === "cli" || saved === "auto" ? saved : "mcp";
  return { mode, enabled: !!(mcp || cli) };
}
export const libtvChannel = computed(() => channelState(settings.value));
export function channelPatch(current: Record<string, unknown>, change: { enabled?: boolean; mode?: LibTvMode }) {
  const state = { ...channelState(current), ...change };
  const ids = new Set<string>(Array.isArray(current.disabledMediaProviders) ? current.disabledMediaProviders : []);
  for (const id of libtvProviders) {
    const active = state.enabled && (state.mode === "auto" || state.mode === (id === "libtv" ? "cli" : "mcp"));
    if (active) ids.delete(id);
    else ids.add(id);
  }
  return { libtvMode: state.mode, disabledMediaProviders: [...ids] };
}
const enabled = computed(() => libtvChannel.value.enabled && libtvChannel.value.mode !== "cli");
export const libtvProgress = shallowRef<{ text: string; entry?: string; desktop?: boolean; generate: boolean }>();
export const libtvRevision = shallowRef(0);
let current: AbortController | undefined;

export function readLibTvStatus(signal?: AbortSignal) {
  return http<LibTvStatus>({ method: "GET", url: base + "status", signal });
}

export function projectId(value: string) {
  let id = value.trim();
  if (id.startsWith("https://")) id = new URL(id).searchParams.get("projectId") ?? "";
  if (!/^[a-f\d]{32}$/i.test(id) && !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id)) throw new Error("请输入项目 UUID 或包含 projectId 的画布链接");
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
  window.dispatchEvent(new Event("mediaConsumptionChanged"));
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
  const entry = status.pending ? status : await http<Entry>({ method: "POST", url: base + "authorize", data: { desktop: actualPlatform.isLocalDesktop }, timeout: 40000, signal });
  const { attempt, url } = entry;
  if (!attempt || !url || !/^http:\/\/127\.0\.0\.1:\d+\/connect$/.test(url)) throw new Error("LibTV 授权入口尚未就绪，请稍后重试");
  try {
    signal.throwIfAborted();
    libtvProgress.value = {
      text: entry.desktop ? "请在 LibTV 窗口登录并确认授权。完成后将自动同步套餐与积分。" : "请在浏览器中登录 LibTV 并授权 myDream。",
      generate, entry: url, desktop: entry.desktop,
    };
    if (!entry.desktop) window.open(url, "_blank", "noopener,noreferrer");
    for (;;) {
      await delay(signal);
      const next = await readLibTvStatus(signal);
      if (next.error) throw new Error(next.error);
      if (next.attempt !== attempt) throw new Error("本次 LibTV 登录已取消或已被替换");
      if (!next.pending && next.authorized) {
        if (entry.desktop && actualPlatform.isLocalDesktop) {
          libtvProgress.value = { text: "已授权，正在核对 LibTV 账号和积分…", generate };
          try {
            const state = await http<{ linked: boolean; notice: string }>({
              method: "POST", url: "/api/libtv/balance", data: { action: "refresh", mcp: true, attempt }, timeout: 18000, signal,
            });
            if (!state.linked || state.notice) ElMessage.info(state.notice || "已授权，可在渠道管理中重新同步积分。");
            window.dispatchEvent(new Event("mediaConsumptionChanged"));
          } catch {
            if (!signal.aborted) ElMessage.info("LibTV 已授权，积分暂未同步，可在渠道管理中刷新。");
          }
        }
        return;
      }
      if (!next.pending) throw new Error("LibTV 登录未完成");
    }
  } finally {
    // 只能取消本次回调，不清除其他窗口后来登录的会话。
    if (signal.aborted && !status.pending) await cancelLibTvLogin(attempt);
  }
}

// 凭据仅由服务端维护。等待发生在任务创建之前，取消时没有可被自动恢复的生成请求。
export async function prepareLibTv(action: Action, caller?: AbortSignal) {
  if (current) throw new Error("已有 LibTV 登录或模型检查正在进行，请稍后重试");
  const generate = action === "generate";
  if (generate && !enabled.value) throw new Error("LibTV MCP 渠道已停用");
  const controller = current = new AbortController();
  const signal = caller ? AbortSignal.any([caller, controller.signal]) : controller.signal;
  const timer = setTimeout(() => { libtvProgress.value ??= { text: "正在检查 LibTV 登录状态…", generate }; }, 700);
  try {
    const state = await http<LibTvStatus>({ method: "POST", url: base + "session", timeout: 90000, signal });
    clearTimeout(timer);
    signal.throwIfAborted();
    if (!state.authorized) await login(state, signal, generate);
    signal.throwIfAborted();
    let result: SyncResult | undefined;
    if (action !== "login" && (!state.catalogReady || action === "sync")) {
      libtvProgress.value = { text: "正在同步 LibTV 图片、视频和音频模型…", generate };
      result = await http<SyncResult>({ method: "POST", url: base + "sync", timeout: 240000, signal });
      invalidateNodeModels("media");
    }
    signal.throwIfAborted();
    if (generate && !enabled.value) throw new Error("LibTV MCP 渠道已停用");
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

export const libtvMedia = {
  enabled,
  async load() {
    try {
      const ready = await prepareLibTv("sync");
      if (ready?.result) ElMessage.success(`已加载 ${ready.result.count} 个 LibTV 图片、视频和音频模型，请选择模型`);
    } catch (error) {
      ElMessage.error(error instanceof Error ? error.message : "LibTV 模型加载失败");
    }
  },
};

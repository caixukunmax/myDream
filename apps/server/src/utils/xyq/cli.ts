import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
import { existsSync, mkdir, writeAtomic } from "@toonflow/file";
import { xyqDirectory, type XyqConfig } from "./config";

const execute = promisify(execFile);
const executable = process.platform === "win32" ? "pippit-tool-cli.exe" : "pippit-tool-cli";
let preparing: Promise<string> | undefined;
export function xyqCliPath() {
  const bundled = join(import.meta.dir, "xyq", executable);
  if (existsSync(bundled)) return bundled;
  const prepared = join(import.meta.dir, "../../../../../build/xyqCli", executable);
  if (existsSync(prepared)) return prepared;
  throw new Error("小云雀 CLI 尚未安装，请按项目的小云雀接入文档安装官方 CLI 后重新构建");
}
function runtimeDirectory() {
  return preparing ??= (async () => {
    const directory = join(xyqDirectory, "runtime");
    await mkdir(directory, { recursive: true });
    // CLI 从工作目录读取 config.toml；固定官方源，避免继承其他工程的接口配置。
    await writeAtomic(join(directory, "config.toml"), 'xyq_api_url = "https://xyq.jianying.com"\n', { mode: 0o600 });
    return directory;
  })().catch(error => { preparing = undefined; throw error; });
}
function xyqEnv(accessKey?: string) {
  const env: NodeJS.ProcessEnv = { ...process.env, PIPPIT_CLI_DISABLE_UPDATE_CHECK: "1", PIPPIT_CLI_SOURCE: "toonflow" };
  for (const name of Object.keys(env)) if (name.toUpperCase() === "XYQ_ACCESS_KEY") delete env[name];
  if (accessKey) env.XYQ_ACCESS_KEY = accessKey;
  return env;
}

// 官方 CLI 管理系统凭据。只保存账号指纹，避免其他工具切换登录后把任务发往另一账号。
async function browserIdentity(signal?: AbortSignal) {
  const { stdout } = await execute(xyqCliPath(), ["status"], {
    cwd: await runtimeDirectory(), env: xyqEnv(), windowsHide: true, timeout: 15000, signal,
  }).catch(() => { throw new Error("无法读取小云雀登录状态，请重新授权"); });
  const state = JSON.parse(stdout);
  if (!state?.logged_in || state.source !== "browser" || !state.uid) throw new Error("小云雀网页登录不可用，请重新授权");
  const uid = String(state.uid);
  const expiresAt = typeof state.expires_at === "string" ? Date.parse(state.expires_at) : NaN;
  return { fingerprint: createHash("sha256").update(uid).digest("hex"), uid, expiresAt: Number.isFinite(expiresAt) ? expiresAt : null };
}

export async function loginXyq(force: boolean, signal: AbortSignal) {
  const args = force ? ["login", "--force"] : ["login"];
  await execute(xyqCliPath(), args, {
    cwd: await runtimeDirectory(), env: xyqEnv(), windowsHide: true, timeout: 200000, signal,
  }).catch(() => { throw new Error("小云雀网页授权未完成，请在官方页面确认后重试"); });
  return (await browserIdentity(signal)).fingerprint;
}

async function linkedIdentity(config: XyqConfig, signal?: AbortSignal) {
  const identity = await browserIdentity(signal);
  if (config.browserId !== identity.fingerprint) throw new Error("小云雀登录账号已变化，请重新授权并同步模型");
  return identity;
}

export async function xyqBalance(config: XyqConfig, signal: AbortSignal) {
  const { total_remain_amount: amount } = await callXyq(["get-credit-balance"], config, signal);
  if (typeof amount !== "string" || !/^\d+(?:\.\d+)?$/.test(amount) || !Number.isFinite(Number(amount))) {
    throw new Error("小云雀未返回有效积分余额");
  }
  return Number(amount);
}

export async function xyqAccount(config: XyqConfig, signal: AbortSignal) {
  if (!config.browserId && !config.accessKey) throw new Error("请先完成小云雀授权");
  let notice = "";
  const total = await xyqBalance(config, signal).catch((error: unknown) => {
    signal.throwIfAborted();
    const expired = error instanceof Error && /登录已失效|HTTP 401|invalid access key/i.test(error.message);
    notice = expired ? (config.browserId ? "登录已失效，请重新授权" : "请检查已保存的 API Key") : "积分读取失败，请核对空间或稍后刷新";
    return null;
  });
  // 读取期间其他应用可能切换共享的 CLI 账号。Key 模式不读取或展示网页登录身份。
  const identity = config.browserId ? await linkedIdentity(config, signal) : null;
  return { uid: identity?.uid ?? null, expiresAt: identity?.expiresAt ?? null, teamId: config.teamId, total, notice, updatedAt: Date.now() };
}

export function safeXyqMessage(value: unknown, config: XyqConfig) {
  let message = String(value || "小云雀请求失败");
  for (const secret of [config.accessKey, encodeURIComponent(config.accessKey)].filter(Boolean)) message = message.replaceAll(secret, "••••••");
  return message.replace(/(Bearer\s+)\S+/gi, "$1••••••").replace(/((?:access[_-]?key|api[_-]?key|token|authorization)["']?\s*[:=]\s*["']?)[^\s"',;}]+/gi, "$1••••••").slice(0, 1600);
}
export async function callXyq(args: string[], config: XyqConfig, signal?: AbortSignal): Promise<Record<string, any>> {
  if (!config.accessKey && !config.browserId) throw Object.assign(new Error("请先在设置 → 媒体模型 → 小云雀 → 配置与同步中完成授权"), { status: 400 });
  if (config.browserId) await linkedIdentity(config, signal);
  signal?.throwIfAborted();
  try {
    const { stdout } = await execute(xyqCliPath(), [...args, "--team-id", config.teamId], {
      cwd: await runtimeDirectory(), windowsHide: true, shell: false, timeout: 120000, maxBuffer: 16 * 1024 * 1024,
      signal, env: xyqEnv(config.accessKey),
    });
    const data = JSON.parse(stdout);
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("小云雀返回格式不正确");
    if (data.error_message && args[0] !== "query-result") throw Object.assign(new Error(String(data.error_message)), {
      code: /^generate-(image|video)$/.test(args[0] ?? "") ? "XYQ_REQUEST_REJECTED" : undefined,
    });
    return data;
  } catch (error) {
    signal?.throwIfAborted();
    const failure = error as Error & { stderr?: string; killed?: boolean; code?: string };
    const detail = failure.stderr || failure.message;
    if (config.browserId && /HTTP 401|invalid access key/i.test(detail)) {
      throw new Error("小云雀登录已失效，请点击“重新授权”更新本机 CLI 登录");
    }
    const rejection = detail.match(/请求返回失败:\s*ret=(-?\d+)\s+errmsg=([^\r\n]+)/);
    const reason = rejection?.[2]?.replace(/\s+log_id=\S+\s*$/, "").trim();
    const invalidThread = /^(?:会话不存在|线程不存在|thread not found|invalid thread_id|thread_id格式错误)[。.!]?$/i.test(reason ?? "");
    // ACT: 只有生成接口明确返回业务拒绝才结束任务；超时、断线、解析失败仍保留未知提交状态。
    const rejected = !failure.killed && /^generate-(image|video)$/.test(args[0] ?? "")
      && (failure.code === "XYQ_REQUEST_REJECTED" || !!rejection && Number(rejection[1]) !== 0 && !!reason);
    throw Object.assign(new Error(safeXyqMessage(failure.killed ? "小云雀 CLI 请求超时；已提交的任务可继续查询，请勿重复生成"
      : rejected ? `小云雀拒绝请求：${reason || detail}` : detail, config)), {
      code: invalidThread ? "XYQ_THREAD_INVALID" : rejected ? "XYQ_REQUEST_REJECTED" : undefined,
    });
  }
}

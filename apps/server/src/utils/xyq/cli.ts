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
export function safeXyqMessage(value: unknown, config: XyqConfig) {
  let message = String(value || "小云雀请求失败");
  for (const secret of [config.accessKey, encodeURIComponent(config.accessKey)].filter(Boolean)) message = message.replaceAll(secret, "••••••");
  return message.replace(/(Bearer\s+)\S+/gi, "$1••••••").replace(/((?:access[_-]?key|api[_-]?key|token|authorization)["']?\s*[:=]\s*["']?)[^\s"',;}]+/gi, "$1••••••").slice(0, 1600);
}
export async function callXyq(args: string[], config: XyqConfig, signal?: AbortSignal): Promise<Record<string, any>> {
  if (!config.accessKey) throw Object.assign(new Error("请先在设置 → 小云雀中填写并保存 Key"), { status: 400 });
  signal?.throwIfAborted();
  try {
    const { stdout } = await execute(xyqCliPath(), [...args, "--team-id", config.teamId], {
      cwd: await runtimeDirectory(), windowsHide: true, shell: false, timeout: 120000, maxBuffer: 16 * 1024 * 1024,
      signal, env: { ...process.env, XYQ_ACCESS_KEY: config.accessKey, PIPPIT_CLI_DISABLE_UPDATE_CHECK: "1", PIPPIT_CLI_SOURCE: "toonflow" },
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

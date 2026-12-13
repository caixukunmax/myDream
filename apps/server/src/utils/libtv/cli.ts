import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { existsSync, mkdir } from "@toonflow/file";
import conf from "@/utils/conf";

export const libtvDirectory = join(dirname(conf.path), "libtv");
const profile = join(libtvDirectory, "profile");
export class CliLoginRequired extends Error {
  constructor() { super("请先在媒体模型设置中授权 LibTV CLI"); }
}
export function hasCliCredentials() {
  return existsSync(join(profile, "credentials.json"));
}
const executable = process.platform === "win32" ? "libtv.exe" : "libtv";
export function libtvPath() {
  return [join(import.meta.dir, "libtv", executable), join(homedir(), ".libtv", executable)].find(path => existsSync(path));
}

// 只调用固定的官方程序。独立配置与工作目录，避免沿用其他 CLI 会话绑定的项目、分组或团队。
export async function callLibTv(args: string[], signal?: AbortSignal, timeout = 30000): Promise<string> {
  const file = libtvPath();
  if (!file) throw new Error("请先安装 LibTV CLI");
  signal?.throwIfAborted();
  await mkdir(libtvDirectory, { recursive: true, mode: 0o700 });
  return new Promise((resolve, reject) => {
    const child = execFile(file, args, {
      cwd: libtvDirectory, windowsHide: true, shell: false, timeout, signal, maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, LIBTV_CONFIG_DIR: profile },
    }, (error, stdout, stderr) => {
      if (!error) return resolve(stdout);
      if (signal?.aborted) return reject(signal.reason);
      // 不向日志和界面回传可能包含提示词、凭据或签名链接的命令行及诊断正文。
      if (/未登录|登录过期|unauthorized|401|login required/i.test(stderr)) return reject(new CliLoginRequired());
      const message = error.killed ? "LibTV 操作超时，请检查云端任务状态"
        : args.includes("--run") ? "LibTV 生成未确认，请先检查云端项目，避免重复扣费"
        : "LibTV 请求失败，请检查网络、授权、项目 ID 和模型参数";
      reject(new Error(message));
    });
    child.stdin?.end();
  });
}

export async function loginLibTv(signal: AbortSignal) {
  await callLibTv(["login", "web", "--open"], signal, 180000);
  await callLibTv(["account", "info"], signal);
}

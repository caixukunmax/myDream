import { appProduct } from "@mydream/server/product";
import { existsSync } from "@mydream/file";
import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";

const system32 = join(process.env.SystemRoot || "C:\\Windows", "System32");
const curl = join(system32, "curl.exe");
const execFileAsync = promisify(execFile);
const attempts = 4;

type Route = { proxy?: string; label: string };
type Request = { url: URL; route: Route; native: boolean; signal: AbortSignal; host: string; total?: number; range?: string };
type Job = { stage: string; file: string; version?: string; binary?: boolean; range?: string; signal?: AbortSignal };

class TransferError extends Error {
  constructor(message: string, readonly retryable = true) { super(message); }
}

// 只查询本次更新源的系统代理，保留 Windows 的自动配置和例外规则。地址不拼入命令或诊断。
async function resolveRoute(base: URL): Promise<Route> {
  if (["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)) return { label: "本机地址" };
  const script = `
    $ErrorActionPreference = "Stop"
    $uri = [Uri]$env:MYDREAM_UPDATE_ORIGIN
    $proxy = [Net.WebRequest]::GetSystemWebProxy().GetProxy($uri)
    if ($proxy -and $proxy -ne $uri) { [Console]::Write($proxy.AbsoluteUri) }
  `;
  try {
    const { stdout } = await execFileAsync(join(system32, "WindowsPowerShell", "v1.0", "powershell.exe"),
      ["-NoProfile", "-NonInteractive", "-Command", script],
      { env: { ...process.env, MYDREAM_UPDATE_ORIGIN: base.origin }, windowsHide: true, timeout: 4000, maxBuffer: 4096 });
    if (stdout.trim()) {
      const proxy = new URL(stdout.trim());
      if (!["http:", "https:"].includes(proxy.protocol) || proxy.username || proxy.password) throw new Error();
      return { proxy: proxy.origin, label: "Windows 系统代理" };
    }
    return { label: "默认网络" };
  } catch {
    return { label: "默认网络（系统代理未能读取）" };
  }
}

function httpFailure(status: number) {
  return new TransferError(`HTTP ${status}`, [408, 425, 429].includes(status) || status >= 500);
}

function describeFailure(error: unknown, signal: AbortSignal) {
  if (signal.aborted) return "请求超时";
  if (error instanceof TransferError) return error.message;
  const code = (error as NodeJS.ErrnoException)?.code;
  if (code === "ECONNRESET") return "连接被重置（ECONNRESET）";
  if (code === "ECONNREFUSED") return "连接被拒绝（ECONNREFUSED）";
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return `域名解析失败（${code}）`;
  if (code === "ETIMEDOUT" || (error as Error)?.name === "AbortError") return "请求超时";
  return code && /^[A-Z0-9_]+$/.test(code) ? code : "连接中断";
}

async function* fetchBytes(req: Request) {
  let url = req.url;
  for (let i = 0; i <= 5; i++) {
    req.host = url.hostname;
    const stall = new AbortController();
    const timer = setTimeout(() => stall.abort(), 45000);
    try {
      const signal = AbortSignal.any([req.signal, stall.signal]);
      const res = await fetch(url, { redirect: "manual", signal, headers: req.range ? { Range: "bytes=" + req.range, "Accept-Encoding": "identity" } : undefined, proxy: req.route.proxy });
      if (res.status === (req.range ? 206 : 200) && res.body) {
        if (req.range && !res.headers.get("content-range")?.startsWith("bytes " + req.range + "/")) {
          await res.body.cancel();
          throw new TransferError("资源范围错误");
        }
        const length = Number(res.headers.get("content-length"));
        if (!res.headers.has("content-encoding") && Number.isSafeInteger(length) && length > 0) req.total = length;
        let received = 0;
        for await (const chunk of res.body) {
          timer.refresh();
          received += chunk.byteLength;
          yield chunk;
        }
        if (!received || (req.total && received !== req.total)) throw new TransferError("响应不完整");
        return;
      }
      await res.body?.cancel();
      const location = res.headers.get("location");
      if (![301, 302, 303, 307, 308].includes(res.status) || !location) throw httpFailure(res.status);
      const next = new URL(location, url);
      if (next.username || next.password || !(next.protocol === "https:" || (url.protocol === "http:" && next.protocol === "http:")))
        throw new TransferError("更新重定向地址无效", false);
      url = next;
    } finally { clearTimeout(timer); }
  }
  throw new TransferError("重定向次数过多", false);
}

// Windows 自带 curl 使用系统 TLS，禁用用户配置；仅向 stdout 输出数据，仍由宿主限长、落盘并校验。
async function* curlBytes(req: Request) {
  const args = ["-q", "--silent", "--fail", "--location", "--max-redirs", "5", "--http1.1",
    "--proto", req.url.protocol === "https:" ? "=https" : "=http,https",
    "--connect-timeout", "12", "--speed-limit", "1", "--speed-time", "45",
    "--write-out", "%{stderr}%{http_code}", "--globoff"];
  if (req.range) args.push("--range", req.range);
  if (req.route.proxy) args.push("--proxy", req.route.proxy);
  const child = spawn(curl, [...args, "--url", req.url.href], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  let status = "";
  child.stderr.setEncoding("utf8").on("data", value => { status = (status + value).slice(-3); });
  const done = new Promise<number | null>(resolve => {
    child.once("error", () => resolve(null));
    child.once("close", resolve);
  });
  const stop = () => { if (child.exitCode === null) child.kill(); };
  req.signal.addEventListener("abort", stop, { once: true });
  try {
    let received = 0;
    for await (const chunk of child.stdout) {
      received += chunk.length;
      yield chunk as Buffer;
    }
    const code = await done;
    req.signal.throwIfAborted();
    if (Number(status) >= 400) throw httpFailure(Number(status));
    if (code !== 0) {
      const reasons: Record<number, string> = {
        5: "代理地址解析失败", 6: "域名解析失败", 7: "无法连接服务器", 18: "文件传输不完整",
        28: "请求超时", 35: "TLS 握手失败", 56: "接收数据中断", 60: "证书校验失败",
      };
      throw new TransferError(code === null ? "下载工具启动失败" : `${reasons[code] ?? "下载失败"}（curl ${code}）`);
    }
    if (!received || (status && status !== (req.range ? "206" : "200"))) throw new TransferError("响应不完整");
  } finally {
    req.signal.removeEventListener("abort", stop);
    stop();
    await done;
  }
}

function bytes(req: Request) {
  return req.native ? curlBytes(req) : fetchBytes(req);
}

async function readJson(req: Request, limit = 65536) {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of bytes(req)) {
    size += chunk.byteLength;
    if (size > limit) throw new TransferError("清单过大", false);
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks, size).toString("utf8")); }
  catch { throw new TransferError("未收到有效的 JSON 清单"); }
}

export async function windowsUpdateNetwork(baseUrl: string) {
  const base = new URL(baseUrl.replace(/\/?$/, "/"));
  if (!["https:", "http:"].includes(base.protocol) || base.username || base.password) throw new Error("更新地址无效");
  const github = base.href === appProduct.releaseUrl + "/";
  const route = await resolveRoute(base);
  const hasCurl = existsSync(curl);

  async function transfer<T>(job: Job, consume: (request: Request) => Promise<T>) {
    const failures: string[] = [];
    const deadline = job.binary ? Date.now() + 15 * 60_000 : undefined;
    let version = job.version;
    for (let i = 0; i < attempts; i++) {
      job.signal?.throwIfAborted();
      if (i) await delay(600 * 2 ** (i - 1), undefined, { signal: job.signal });
      const remaining = deadline ? deadline - Date.now() : 12000;
      if (remaining <= 0) break;
      const timeout = AbortSignal.timeout(remaining);
      const signal = job.signal ? AbortSignal.any([job.signal, timeout]) : timeout;
      const req: Request = { url: new URL(job.file, base), route, native: hasCurl && i % 2 === 1, signal, range: job.range, host: base.hostname };
      try {
        // 仅内置源允许切换 GitHub 版本直链。自定义更新源始终留在用户配置的渠道。
        if (github && !version && i === 2) {
          const api = new URL("https://api.github.com/repos/caixukunmax/myDream/releases/latest");
          const release = await readJson({ ...req, url: api, host: api.hostname, native: hasCurl, signal: AbortSignal.timeout(4500) }, 512 * 1024).catch(() => null);
          if (/^v\d+\.\d+\.\d+$/.test(release?.tag_name)) version = release.tag_name.slice(1);
        }
        if (github && version && (job.range ? i < 2 : i >= 2)) req.url = new URL(`../../download/v${version}/${job.file}`, base);
        req.url.searchParams.set("transaction", randomUUID());
        const result = await consume(req);
        console.info(`[更新] ${job.stage}完成 · ${route.label} · ${req.native ? "Windows" : "内置"} · 重试 ${i} 次`);
        return result;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException)?.code;
        if (code && ["ENOSPC", "EACCES", "EPERM", "EROFS", "EEXIST", "ENOENT"].includes(code)) throw error;
        failures.push(`${req.native ? "Windows" : "内置"} · ${req.host} · ${describeFailure(error, signal)}`);
        if (error instanceof TransferError && !error.retryable) break;
      }
    }
    throw new Error(`${job.stage}失败（${route.label}，重试 ${failures.length - 1} 次）\n${failures.join("\n")}\n请检查网络或代理，也可前往下载页手动安装。`);
  }

  return {
    resource: (file: string, version: string, start: number, length: number, signal: AbortSignal) =>
      transfer({ file, version, stage: "下载资源", binary: true, range: start + "-" + (start + length - 1), signal }, async request => {
        const data = new Uint8Array(length);
        let offset = 0;
        for await (const chunk of bytes(request)) {
          if (offset + chunk.length > length) throw new TransferError("服务器未按范围返回资源");
          data.set(chunk, offset);
          offset += chunk.length;
        }
        if (offset !== length) throw new TransferError("资源不完整");
        return data;
      }),
    manifest: (job: Job) => transfer(job, request => readJson(request)),
    download: (job: Job, save: (stream: AsyncIterable<Uint8Array>, total: () => number | undefined, signal: AbortSignal) => Promise<void>) =>
      transfer({ ...job, binary: true }, request => save(bytes(request), () => request.total, request.signal)),
  };
}

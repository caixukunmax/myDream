import { localAddress } from "./config";

export async function engineFetch(baseUrl: string, path: string, init: RequestInit = {}, signal?: AbortSignal, timeout = 10000) {
  const base = localAddress(baseUrl);
  const url = new URL(path, base);
  if (url.origin !== base || !path.startsWith("/") || path.startsWith("//")) throw new Error("引擎请求地址无效");
  let response: Response;
  try {
    response = await fetch(url, { ...init, redirect: "error", signal: AbortSignal.any([
      AbortSignal.timeout(timeout), ...(signal ? [signal] : []), ...(init.signal ? [init.signal] : []),
    ]) });
  } catch (cause) {
    if (signal?.aborted || init.signal?.aborted) throw cause;
    const reason = cause instanceof Error && cause.name === "TimeoutError" ? "请求超时" : "连接失败";
    throw Object.assign(new Error(`本地引擎${reason}（${url.host}${url.pathname}），请检查引擎服务与执行日志`, { cause }), { code: "LOCAL_ENGINE_UNAVAILABLE" });
  }
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 1200);
    throw Object.assign(new Error(`引擎返回 ${response.status}${detail ? `：${detail}` : ""}`), { status: response.status >= 500 ? 502 : 400, nativeStatus: response.status });
  }
  return response;
}
export async function engineJson(baseUrl: string, path: string, body?: unknown, signal?: AbortSignal, timeout?: number): Promise<any> {
  const response = await engineFetch(baseUrl, path, body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }, signal, timeout);
  return response.json();
}
export function pause(milliseconds: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal?.throwIfAborted();
    const finish = () => { signal?.removeEventListener("abort", abort); resolve(); };
    const timer = setTimeout(finish, milliseconds);
    const abort = () => { clearTimeout(timer); signal?.removeEventListener("abort", abort); reject(signal?.reason); };
    signal?.addEventListener("abort", abort, { once: true });
  });
}

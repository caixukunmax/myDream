import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { join } from "node:path";
import { mkdir, readFileSync, rmSync, writeAtomicSync } from "@toonflow/file";
import { z } from "zod";
import { libtvDirectory } from "./cli";

const issuer = "https://mcp.liblib.tv";
export const resource = issuer + "/mcp";
const scope = "libtv:account:read libtv:project:read libtv:project:write libtv:media:write libtv:task:write";
const file = join(libtvDirectory, "oauth.json");
const sessionSchema = z.object({
  client: z.string().min(1), access: z.string().min(1), refresh: z.string().optional(), expires: z.number(),
  attempt: z.uuid().optional(),
});
type Session = z.infer<typeof sessionSchema>;
let pending: { attempt: string; url?: string; closeWindow?: () => void; cancel(): void } | undefined;
let lastError = "";
let refreshing: Promise<Session> | undefined;
let revision = 0;

function load() {
  try { return sessionSchema.parse(JSON.parse(readFileSync(file, "utf8"))); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw new Error("无法读取 LibTV 授权，请清除本地授权后再试");
  }
}

export class LoginRequired extends Error {
  status = 403;
  constructor() { super("请登录 LibTV MCP 后继续"); }
}

async function request(path: string, body?: string | URLSearchParams) {
  const response = await fetch(issuer + path, {
    method: body ? "POST" : "GET", body, redirect: "error", signal: AbortSignal.timeout(15000),
    headers: { Accept: "application/json", ...(typeof body === "string" ? { "Content-Type": "application/json" } : {}) },
  }).catch(() => { throw new Error("无法连接 LibTV 授权服务"); });
  if (!response.ok) {
    if (path === "/token" && body instanceof URLSearchParams && body.get("grant_type") === "refresh_token") {
      const reason = await response.json().catch(() => null) as { error?: string } | null;
      if (response.status === 401 || reason?.error === "invalid_grant" || reason?.error === "invalid_client") throw new LoginRequired();
      throw new Error("LibTV 暂时无法续期，请稍后重试");
    }
    await response.body?.cancel();
    throw new Error("LibTV " + path + " 返回 HTTP " + response.status + "，请重新授权");
  }
  const data = await response.json().catch(() => null);
  if (!data || typeof data !== "object") throw new Error("LibTV 授权服务响应无效");
  return data as Record<string, unknown>;
}

async function exchange(client: string, params: Record<string, string>, version: number, attempt?: string, refresh?: string) {
  const data = await request("/token", new URLSearchParams({ client_id: client, resource, ...params }));
  if (typeof data.access_token !== "string" || !data.access_token || String(data.token_type).toLowerCase() !== "bearer") {
    throw new Error("LibTV 授权响应无效");
  }
  const next: Session = { client, attempt, access: data.access_token,
    refresh: typeof data.refresh_token === "string" ? data.refresh_token : refresh,
    expires: Date.now() + (Number(data.expires_in) || 3600) * 1000 };
  await mkdir(libtvDirectory, { recursive: true, mode: 0o700 });
  if (version !== revision) throw new Error("授权已取消");
  writeAtomicSync(file, JSON.stringify(next), { mode: 0o600 });
  return next;
}

export function expireAccess(rejected: Session) {
  if (!pending && load()?.access === rejected.access) {
    revision++;
    rmSync(file, { force: true });
  }
}

export async function mcpAccess(rejected?: Session) {
  const session = load();
  if (pending || !session || (rejected && rejected.client !== session.client)) throw new LoginRequired();
  if (refreshing) return refreshing;
  if (session.expires > Date.now() + 30000 && rejected?.access !== session.access) return session;
  if (!session.refresh) {
    expireAccess(session);
    throw new LoginRequired();
  }
  refreshing = exchange(session.client, { grant_type: "refresh_token", refresh_token: session.refresh }, revision, session.attempt, session.refresh)
    .catch(error => {
      if (error instanceof LoginRequired) expireAccess(session);
      throw error;
    }).finally(() => { refreshing = undefined; });
  return refreshing;
}

export async function activeClient() {
  const session = load();
  if (!pending && session && (session.expires > Date.now() || session.refresh)) return session.client;
}

export async function oauthStatus() {
  const session = load();
  const authorized = !pending && !!session && (session.expires > Date.now() + 30000 || !!session.refresh);
  return { pending: !!pending, desktop: !!pending?.closeWindow, authorized, error: lastError, attempt: pending?.attempt ?? session?.attempt, url: pending?.url };
}

export function cancelOAuth(attempt: string) {
  if (pending?.attempt === attempt) pending.cancel();
}

export function disconnectMcp() {
  pending?.cancel();
  revision++;
  lastError = "";
  rmSync(file, { force: true });
}

// 官方页面自行跳回独立回环端口，授权码不进入应用路由、前端状态或日志。
export async function startOAuth(openWindow?: (url: string) => () => void) {
  if (pending || refreshing) throw Object.assign(new Error("已有 LibTV 授权正在进行"), { status: 409 });
  const attempt = randomUUID();
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const version = ++revision;
  lastError = "";
  let client = "", redirect = "", url = "";
  let used = false;
  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    if (!req.url || req.method !== "GET" || !url || req.headers.host !== new URL(redirect).host || used) return res.writeHead(404).end();
    if (!URL.canParse(req.url, redirect)) return res.writeHead(400).end();
    const callback = new URL(req.url, redirect);
    if (callback.origin !== new URL(redirect).origin) return res.writeHead(400).end();
    if (callback.pathname === "/connect") return res.writeHead(302, { Location: url }).end();
    if (callback.pathname !== "/callback" || callback.searchParams.get("state") !== state) return res.writeHead(400).end("无效的授权请求");
    used = true;
    try {
      const code = callback.searchParams.get("code");
      if (!code || callback.searchParams.has("error")) throw new Error("LibTV 授权未获确认");
      await exchange(client, { grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirect }, version, attempt);
      res.end("myDream 已登录 LibTV，可以关闭此页面。等待授权的操作将自动继续。");
    } catch (error) {
      if (revision === version) lastError = error instanceof Error ? error.message : "授权失败";
      res.writeHead(400).end("授权未完成，请返回 myDream 查看状态。");
    } finally { finish(); }
  });
  const timer = setTimeout(() => { lastError = "授权超时，请重试"; finish(); }, 600000);
  timer.unref();
  function finish() {
    if (pending?.cancel !== finish) return;
    clearTimeout(timer);
    const close = pending.closeWindow;
    if (close) setTimeout(() => { try { close(); } catch { /* 授权窗口已关闭 */ } }, 250);
    pending = undefined;
    revision++;
    server.close();
  }
  pending = { attempt, cancel: finish };
  try {
    const metadata = await request("/.well-known/oauth-authorization-server");
    if (metadata.issuer !== issuer + "/" || metadata.authorization_endpoint !== issuer + "/authorize" ||
        metadata.token_endpoint !== issuer + "/token" || metadata.registration_endpoint !== issuer + "/register" ||
        !Array.isArray(metadata.code_challenge_methods_supported) || !metadata.code_challenge_methods_supported.includes("S256")) {
      throw new Error("LibTV OAuth 服务信息与预期不符");
    }
    if (revision !== version) throw new Error("授权已取消");
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("无法开启本机回调");
    const origin = "http://127.0.0.1:" + address.port;
    redirect = origin + "/callback";
    const registration = await request("/register", JSON.stringify({
      client_name: "myDream", redirect_uris: [redirect], token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], scope,
    }));
    if (typeof registration.client_id !== "string" || !registration.client_id || revision !== version) throw new Error("LibTV 客户端未注册");
    client = registration.client_id;
    url = issuer + "/authorize?" + new URLSearchParams({ response_type: "code", client_id: client, redirect_uri: redirect,
      scope, resource, state, code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256" });
    pending.url = origin + "/connect";
    if (openWindow) {
      try { pending.closeWindow = openWindow(pending.url); }
      catch { /* 桌面窗口不可用，仍可在系统浏览器授权 */ }
    }
    return { url: pending.url, attempt, desktop: !!pending.closeWindow };
  } catch (error) { finish(); throw error; }
}

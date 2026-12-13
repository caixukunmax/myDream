import { authorizationWindow, balanceStatus, disconnectBalance, manageBalance } from "@/utils/libtv/balance";
import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import u from "@/utils";
import { isEnabled } from "@/utils/multiTenant/mode";
import { libtvCatalog, syncLibTv } from "@/utils/libtv/catalog";
import { callLibTv, CliLoginRequired, hasCliCredentials, libtvPath, loginLibTv } from "@/utils/libtv/cli";
import { cancelOAuth, disconnectMcp, LoginRequired, oauthStatus, startOAuth } from "@/utils/libtv/oauth";
import { mediaCapabilities, withLibTvConnection } from "@/utils/libtv/mcp";
import { catalogReady, syncMcpModels } from "@/utils/libtv/videoCatalog";

const router = Router();
router.use((req, res, next) => {
  u.mcpControl.assertAppRequest(req);
  if (isEnabled() || !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress ?? "")) {
    throw Object.assign(new Error("仅可从本机应用管理 LibTV"), { status: 403 });
  }
  res.set("Cache-Control", "no-store");
  next();
});
async function status(sync = false) {
  const catalog = await (sync ? syncLibTv() : libtvCatalog());
  return { cliReady: !!libtvPath(), cliCredentials: hasCliCredentials(), syncedAt: catalog.syncedAt, skipped: catalog.skipped };
}
router.get("/balance", (_req, res) => { res.json(success(balanceStatus())); });
router.post("/balance", validateFields({ action: z.enum(["open", "refresh", "disconnect"]), mcp: z.boolean().optional(), attempt: z.uuid().optional() }), async (req, res) => {
  if (!u.workspace.isLocalWorkspaceRequest(req)) throw Object.assign(new Error("仅允许本机操作"), { status: 403 });
  const { action, mcp, attempt } = req.body;
  if (action === "refresh" && mcp) {
    const session = await oauthStatus();
    if (!session.authorized || attempt && session.attempt !== attempt) throw Object.assign(new Error("LibTV 登录已变更，请刷新状态"), { status: 409 });
    return res.json(success(await manageBalance(action, () => withLibTvConnection(async connection => {
      const doctor = await connection.call("doctor", {}, 5000);
      return (doctor.data ?? doctor).identity;
    }, AbortSignal.timeout(10000)))));
  }
  res.json(success(await manageBalance(action)));
});
let loggingIn = false;
router.get("/mcp/status", async (_req, res) => { res.json(success(await oauthStatus())); });
// 只在渠道详情展开后查询，登录轮询不请求远端。仅返回当前身份，不转发账号列表或成员资料。
const idField = z.union([z.int().nonnegative(), z.string().trim().regex(/^\d+$/)]).transform(String);
const identitySchema = z.object({
  nickname: z.string().trim().min(1).max(128),
  userId: idField.nullish(),
  userUuid: z.string().regex(/^(?:[0-9a-f]{32}|[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/i).nullish(),
  activeTeamId: idField.nullish(),
  activeAccountId: idField.nullish(),
  accounts: z.object({
    accounts: z.array(z.object({ accountId: idField, accountName: z.string().trim().max(128).nullish() })),
  }).optional().catch(undefined),
});
router.get("/mcp/identity", async (req, res) => {
  if (!u.workspace.isLocalWorkspaceRequest(req)) throw Object.assign(new Error("仅允许本机操作"), { status: 403 });
  const session = await oauthStatus();
  if (!session.authorized) return res.json(success(null));
  try {
    const identity = await withLibTvConnection(async connection => {
      const doctor = await connection.call("doctor", {}, 6500);
      const parsed = identitySchema.safeParse((doctor.data ?? doctor).identity);
      if (!parsed.success) throw new Error("无法识别 LibTV 账号信息");
      const { nickname, userId, userUuid, activeTeamId, activeAccountId, accounts } = parsed.data;
      const personal = activeTeamId == null ? null : activeTeamId === "0";
      const team = personal === false ? accounts?.accounts.find(item => item.accountId === activeAccountId)?.accountName : undefined;
      return { nickname, userId, userUuid, personal, team };
    }, AbortSignal.timeout(12000));
    const current = await oauthStatus();
    res.json(success(current.authorized && current.attempt === session.attempt ? identity : null));
  } catch (error) {
    if (!(error instanceof LoginRequired)) throw error;
    res.json(success(null));
  }
});
// 仅在用户主动请求模型时检查远端会话。目录展示和后台轮询不触发登录。
router.post("/mcp/session", async (_req, res) => {
  const before = await oauthStatus();
  if (before.pending || !before.authorized) return res.json(success(before));
  try {
    const ready = await withLibTvConnection(connection => catalogReady(connection.clientId));
    res.json(success({ ...await oauthStatus(), catalogReady: ready }));
  } catch (error) {
    if (!(error instanceof LoginRequired)) throw error;
    res.json(success(await oauthStatus()));
  }
});
router.get("/mcp/capabilities", async (_req, res) => { res.json(success(await mediaCapabilities())); });
router.post("/mcp/sync", async (_req, res) => {
  const { models, skipped } = await syncMcpModels();
  const counts = Object.fromEntries(["image", "video", "audio"].map(type => [type, models.filter(item => item.type === type).length]));
  res.json(success({ count: models.length, counts, skipped }));
});
router.post("/mcp/authorize", async (req, res) => {
  const desktop = req.body?.desktop === true && u.workspace.isLocalWorkspaceRequest(req);
  const entry = await startOAuth(desktop ? authorizationWindow() : undefined);
  if (res.destroyed) return cancelOAuth(entry.attempt);
  res.json(success(entry));
});
router.post("/mcp/cancel", validateFields({ attempt: z.uuid() }), (req, res) => {
  cancelOAuth(req.body.attempt);
  res.json(success(null));
});
router.delete("/mcp/authorization", async (_req, res) => {
  disconnectMcp();
  disconnectBalance();
  res.json(success(null));
});
router.get("/status", async (_req, res) => { res.json(success(await status())); });
// 仅由“检查登录”发起，账号列表不离开服务端。
router.get("/account", async (_req, res) => {
  try {
    await callLibTv(["account", "list"], undefined, 15000);
    res.json(success({ connected: true }));
  } catch (error) {
    if (!(error instanceof CliLoginRequired)) throw error;
    res.json(success({ connected: false }));
  }
});
router.post("/sync", async (_req, res) => { res.json(success(await status(true))); });
router.post("/login", async (_req, res) => {
  if (loggingIn) throw Object.assign(new Error("已有授权请求正在等待确认"), { status: 409 });
  const controller = new AbortController();
  const close = () => controller.abort();
  res.once("close", close);
  loggingIn = true;
  try {
    await loginLibTv(controller.signal);
    res.json(success({ connected: true }));
  } finally {
    res.off("close", close);
    loggingIn = false;
  }
});
export default router;

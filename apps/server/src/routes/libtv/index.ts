import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import u from "@/utils";
import { isEnabled } from "@/utils/multiTenant/mode";
import { libtvCatalog, syncLibTv } from "@/utils/libtv/catalog";
import { libtvPath, loginLibTv } from "@/utils/libtv/cli";
import { cancelOAuth, disconnectMcp, LoginRequired, oauthStatus, startOAuth } from "@/utils/libtv/oauth";
import { videoCapabilities, withVideoConnection } from "@/utils/libtv/mcp";
import { catalogReady, syncVideoModels } from "@/utils/libtv/videoCatalog";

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
  return { cliReady: !!libtvPath(), syncedAt: catalog.syncedAt, skipped: catalog.skipped };
}
let loggingIn = false;
router.get("/mcp/status", async (_req, res) => { res.json(success(await oauthStatus())); });
// 仅在用户主动请求模型时检查远端会话。目录展示和后台轮询不触发登录。
router.post("/mcp/session", async (_req, res) => {
  const before = await oauthStatus();
  if (before.pending || !before.authorized) return res.json(success(before));
  try {
    const ready = await withVideoConnection(connection => catalogReady(connection.clientId));
    res.json(success({ ...await oauthStatus(), catalogReady: ready }));
  } catch (error) {
    if (!(error instanceof LoginRequired)) throw error;
    res.json(success(await oauthStatus()));
  }
});
router.get("/mcp/capabilities", async (_req, res) => { res.json(success(await videoCapabilities())); });
router.post("/mcp/sync", async (_req, res) => {
  const { models, skipped } = await syncVideoModels();
  res.json(success({ count: models.length, skipped }));
});
router.post("/mcp/authorize", async (_req, res) => {
  const entry = await startOAuth();
  if (res.destroyed) return cancelOAuth(entry.attempt);
  res.json(success(entry));
});
router.post("/mcp/cancel", validateFields({ attempt: z.uuid() }), (req, res) => {
  cancelOAuth(req.body.attempt);
  res.json(success(null));
});
router.delete("/mcp/authorization", async (_req, res) => {
  disconnectMcp();
  res.json(success(null));
});
router.get("/status", async (_req, res) => { res.json(success(await status())); });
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

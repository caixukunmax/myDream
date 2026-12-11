import { Router } from "express";
import { success } from "@/lib/responseFormat";
import { validateFields } from "@/lib/middleware";
import u from "@/utils";
import { isEnabled } from "@/utils/multiTenant/mode";
import { configInput, getXyqConfig, publicConfig, saveXyqConfig } from "@/utils/xyq/config";
import { getXyqCatalog, syncXyqCatalog } from "@/utils/xyq/catalog";
import { callXyq, xyqCliPath } from "@/utils/xyq/cli";

const router = Router();
router.use((req, res, next) => {
  u.mcpControl.assertAppRequest(req);
  if (isEnabled() || !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress ?? "")) throw Object.assign(new Error("小云雀 Key 仅可从本机应用管理"), { status: 403 });
  res.set("Cache-Control", "no-store");
  next();
});
async function status() {
  const config = await getXyqConfig(), catalog = await getXyqCatalog(config);
  let cliReady = true;
  try { xyqCliPath(); } catch { cliReady = false; }
  return { ...publicConfig(config), cliReady, syncedAt: catalog.syncedAt, models: catalog.models.map(item => ({ id: item.model.id, name: item.model.label, type: item.model.type })), skipped: catalog.skipped };
}
router.get("/status", async (_req, res) => { res.json(success(await status())); });
router.put("/config", validateFields(configInput.shape), async (req, res) => {
  await saveXyqConfig(configInput.parse(req.body));
  res.json(success(await status()));
});
router.post("/verify", async (_req, res) => {
  // status 仅核实本地凭据来源；强制刷新官方模型目录才验证远端鉴权。
  const config = await getXyqConfig();
  await callXyq(["model", "list", "--type", "image", "--refresh"], config);
  res.json(success({ connected: true }));
});
router.post("/sync", async (_req, res) => {
  await syncXyqCatalog();
  res.json(success(await status()));
});
export default router;

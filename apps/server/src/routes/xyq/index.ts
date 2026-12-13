import { Router } from "express";
import { z } from "zod";
import { success } from "@/lib/responseFormat";
import { validateFields } from "@/lib/middleware";
import { xyqRequest } from "@/lib/xyqRequest";
import { configInput, getXyqConfig, publicConfig, saveXyqConfig } from "@/utils/xyq/config";
import { getXyqCatalog, syncXyqCatalog } from "@/utils/xyq/catalog";
import { callXyq, loginXyq, xyqCliPath } from "@/utils/xyq/cli";

const router = Router();
router.use(xyqRequest);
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
let loggingIn = false;
router.post("/login", validateFields({ expectedRevision: z.string().min(1), force: z.boolean() }), async (req, res) => {
  if (loggingIn) throw Object.assign(new Error("已有小云雀授权正在进行"), { status: 409 });
  loggingIn = true;
  const controller = new AbortController();
  const close = () => controller.abort();
  res.once("close", close);
  try {
    const config = await getXyqConfig();
    if (config.revision !== req.body.expectedRevision || config.accessKey) throw new Error("小云雀配置已变化或已保存 Key，请刷新设置");
    const browserId = await loginXyq(req.body.force === true, controller.signal);
    await callXyq(["model", "list", "--type", "image", "--refresh"], { ...config, browserId }, controller.signal);
    controller.signal.throwIfAborted();
    await saveXyqConfig({ expectedRevision: config.revision, teamId: config.teamId }, browserId);
    res.json(success(await status()));
  } finally {
    res.off("close", close);
    loggingIn = false;
  }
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

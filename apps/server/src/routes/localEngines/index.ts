import { Router } from "express";
import { z } from "zod";
import { success } from "@/lib/responseFormat";
import { validateFields } from "@/lib/middleware";
import u from "@/utils";
import { isEnabled } from "@/utils/multiTenant/mode";
import { configSchema, engineIds, getConfig, saveConfig } from "@/utils/localEngines/config";
import { operate, status, unsettled } from "@/utils/localEngines/control";

const router = Router();
router.use((req, _res, next) => {
  u.mcpControl.assertAppRequest(req);
  const remote = req.socket.remoteAddress;
  if (isEnabled() || !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(remote ?? "")) throw Object.assign(new Error("本地引擎仅可从本机应用管理"), { status: 403 });
  next();
});
router.get("/status", async (_req, res) => { res.set("Cache-Control", "no-store").json(success(await status())); });
router.put("/config", validateFields({ config: configSchema, expectedRevision: z.string().min(1).max(100) }), async (req, res) => {
  const previous = await getConfig();
  const current = await status();
  for (const id of engineIds) {
    if (JSON.stringify(previous.config[id]) === JSON.stringify(req.body.config[id])) continue;
    if (current.engines.find(engine => engine.engineId === id)?.pending || await unsettled(id)) throw Object.assign(new Error("该引擎有未完成的本地任务，暂不能更改连接配置"), { status: 409 });
  }
  await saveConfig(req.body.config, req.body.expectedRevision);
  res.json(success(await status()));
});
router.post("/operate", validateFields({ engineId: z.enum(engineIds), action: z.enum(["start", "stop", "release"]) }), async (req, res) => {
  await operate(req.body.engineId, req.body.action);
  res.json(success(await status()));
});
export default router;

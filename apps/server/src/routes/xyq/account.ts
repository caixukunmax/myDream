import { Router } from "express";
import { success } from "@/lib/responseFormat";
import { xyqRequest } from "@/lib/xyqRequest";
import { getXyqConfig } from "@/utils/xyq/config";
import { xyqAccount } from "@/utils/xyq/cli";

const router = Router();
router.get("/", xyqRequest, async (_req, res) => {
  const controller = new AbortController();
  const close = () => controller.abort();
  res.once("close", close);
  const timeout = AbortSignal.timeout(15000);
  try {
    const config = await getXyqConfig();
    const account = await xyqAccount(config, AbortSignal.any([controller.signal, timeout]));
    if ((await getXyqConfig()).revision !== config.revision) {
      throw Object.assign(new Error("小云雀配置已变化，请刷新账号"), { status: 409 });
    }
    if (!res.destroyed) res.json(success({ ...account, revision: config.revision }));
  } catch (error) {
    if (controller.signal.aborted) return;
    if (timeout.aborted) throw new Error("小云雀账号查询超时，请稍后刷新");
    throw error;
  } finally {
    res.off("close", close);
  }
});

export default router;

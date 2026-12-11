import { Router } from "express";
import { z } from "zod";
import u from "@/utils";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";

const router = Router();

export default router.post("/", validateFields({ directory: z.string().min(1).max(4096) }), async (req, res) => {
  if (!u.workspace.isLocalWorkspaceRequest(req)) throw Object.assign(new Error("仅支持本机项目整理定稿目录"), { status: 403 });
  const directory = await u.workspace.resolveWorkspace(req, req.body.directory);
  res.json(success(await u.finalAssets.syncFinalAssets(directory)));
});

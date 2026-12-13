import { Router } from "express";
import { z } from "zod";
import { appProduct } from "@/lib/product";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

export default Router().get("/", validateFields({
  directory: z.string().min(1).max(4096),
  offset: z.string().regex(/^\d{1,8}$/).optional(),
  limit: z.string().regex(/^(?:[1-9]|[1-4]\d|50)$/).optional(),
}, "query"), async (req, res) => {
  if (!appProduct.localOnly || !u.workspace.isLocalWorkspaceRequest(req)) throw Object.assign(new Error("仅允许本机工作区读取任务"), { status: 403 });
  const cwd = await u.workspace.resolveWorkspace(req, req.query.directory as string);
  res.set("Cache-Control", "no-store").json(success(await u.mediaTasks.list(cwd, Number(req.query.offset ?? 0), Number(req.query.limit ?? 30), req.get("x-toonflow-history") === "1")));
});

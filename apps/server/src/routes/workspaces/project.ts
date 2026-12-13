import { Router } from "express";
import { z } from "zod";
import u from "@/utils";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import { localProject } from "@/utils/workspace/projectFiles";
import { changeSchema, openProject } from "@/utils/workspace/project";

const input = z.strictObject({ directory: z.string().min(1).max(4096), change: changeSchema.optional() });
export default Router().post("/", validateFields(input.shape), async (req, res) => {
  if (!localProject() || !u.workspace.isLocalWorkspaceRequest(req)) throw Object.assign(new Error("仅允许本机项目操作"), { status: 403 });
  const { directory, change } = input.parse(req.body);
  const root = await u.workspace.resolveWorkspace(req, directory);
  res.set("Cache-Control", "no-store").json(success(await openProject(root, change)));
});

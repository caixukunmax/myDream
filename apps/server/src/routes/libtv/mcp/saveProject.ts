import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import u from "@/utils";
import { libtvProjectId, saveManualProject } from "@/utils/libtv/project";

const optionalId = z.union([z.literal(""), libtvProjectId]);
export default Router().put("/", validateFields({
  directory: z.string().min(1).max(4096), project: optionalId, expected: optionalId,
}), async (req, res) => {
  const directory = await u.workspace.resolveWorkspace(req, req.body.directory);
  res.json(success(saveManualProject(directory, req.body.project, req.body.expected)));
});

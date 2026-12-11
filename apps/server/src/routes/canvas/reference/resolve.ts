import { Router } from "express";
import { z } from "zod";
import { nodeReferenceSchema } from "@toonflow/tool-canvas/runtime";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

export default Router().post("/", validateFields({ directory: z.string().min(1).max(4096), reference: z.union([nodeReferenceSchema, z.string().min(1).max(16384)]) }), async (req, res) => {
  u.mcpControl.assertAppRequest(req);
  const directory = await u.workspace.resolveWorkspace(req, req.body.directory);
  res.set("Cache-Control", "no-store").json(success(await u.nodeReference.resolveNodeReference(directory, req.body.reference)));
});

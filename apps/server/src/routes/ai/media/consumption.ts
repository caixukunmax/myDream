import { Router } from "express";
import { z } from "zod";
import { appProduct } from "@/lib/product";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import { creditAmount } from "@/utils/media/consumption";
import u from "@/utils";

export default Router().post("/", validateFields({
  directory: z.string().min(1).max(4096),
  mediaType: z.enum(["image", "video", "audio"]),
  request: z.record(z.string(), z.json()),
  edit: z.strictObject({ taskId: z.uuid(), credits: creditAmount.nullable() }).optional(),
}), async (req, res) => {
  u.mcpControl.assertAppRequest(req);
  if (!appProduct.localOnly || !u.workspace.isLocalWorkspaceRequest(req)) throw Object.assign(new Error("仅允许本机工作区查看消耗"), { status: 403 });
  const { directory, mediaType, request, edit } = req.body;
  const schema = mediaType === "image" ? u.mediaSchemas.imageGenerationSchema
    : mediaType === "video" ? u.mediaSchemas.videoGenerationSchema : u.mediaSchemas.audioGenerationSchema;
  const parsed = schema.extend({ prompt: z.string().max(100000) }).safeParse(request);
  if (!parsed.success) throw Object.assign(new Error("消耗查询参数无效"), { status: 400 });
  const cwd = await u.workspace.resolveWorkspace(req, directory);
  res.set("Cache-Control", "no-store").json(success(await u.mediaTasks.consumption(cwd, mediaType, parsed.data, edit)));
});

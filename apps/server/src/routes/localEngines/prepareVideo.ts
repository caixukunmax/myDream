import { Router } from "express";
import { z } from "zod";
import u from "@/utils";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import { isEnabled } from "@/utils/multiTenant/mode";
import { readReference } from "@/utils/media/generation";
import { videoGenerationSchema } from "@/utils/media/schemas";
import { prepareLocalH3Video } from "@/utils/localEngines/media";

export default Router().post("/", validateFields({ directory: z.string().min(1).max(4096), request: videoGenerationSchema }), async (req, res) => {
  u.mcpControl.assertAppRequest(req);
  if (isEnabled() || !u.workspace.isLocalWorkspaceRequest(req)) throw Object.assign(new Error("仅支持本机项目准备 H3 工作流"), { status: 403 });
  const request = videoGenerationSchema.parse(req.body.request);
  if (request.providerId !== "localEngines" || request.modelId !== "h3Full1130" || request.other?.audioDriver !== true && !request.firstFrame) throw new Error("仅支持已设置首帧锁定或开启音频驱动的本地 H3 节点");
  const directory = await u.workspace.resolveWorkspace(req, req.body.directory);
  const controller = new AbortController();
  const closed = () => { if (!res.writableEnded) controller.abort(); };
  res.once("close", closed);
  try {
    const signal = controller.signal;
    const [images, videos, audios] = await Promise.all([
      Promise.all((request.images ?? []).map(ref => readReference(directory, ref, "image", signal))),
      Promise.all((request.videos ?? []).map(ref => readReference(directory, ref, "video", signal))),
      Promise.all((request.audios ?? []).map(ref => readReference(directory, ref, "audio", signal))),
    ]);
    const result = await prepareLocalH3Video({ ...request, model: request.modelId, images, videos, audios,
      firstFrame: request.firstFrame ? await readReference(directory, request.firstFrame, "image", signal) : undefined,
      lastFrame: request.lastFrame ? await readReference(directory, request.lastFrame, "image", signal) : undefined }, signal);
    res.set("Cache-Control", "no-store").json(success(result));
  } finally { res.off("close", closed); }
});

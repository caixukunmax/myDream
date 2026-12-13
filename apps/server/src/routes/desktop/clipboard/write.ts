import { Router } from "express";
import { z } from "zod";
import u from "@/utils";
import { validateFields } from "@/lib/middleware";
import { error, success } from "@/lib/responseFormat";

export default Router().post("/", validateFields({
  text: z.string().optional(),
  format: z.enum(["image", "imageFile"]).optional(),
  image: z.string().optional(),
}), async (req, res) => {
  const desktop = u.desktop.getDesktopRuntime(req);
  if (req.body.format === "image" || req.body.format === "imageFile") {
    if (!req.body.image) return res.status(400).json(error("缺少图片数据", null, 400));
    const png = await new Bun.Image(Buffer.from(req.body.image, "base64")).png().buffer();
    if (req.body.format === "imageFile") {
      if (!desktop || process.platform !== "win32") return res.status(400).json(error("仅支持 Windows 桌面端复制图片文件", null, 400));
      await u.fileClipboard.copyPreviewFile(png);
      return res.json(success({ asFile: true }));
    }
    desktop.writeClipboardImage(new Uint8Array(png));
  } else if (typeof req.body.text === "string") {
    desktop.writeClipboardText(req.body.text);
  } else {
    return res.status(400).json(error("缺少剪贴板内容", null, 400));
  }
  res.json(success());
});

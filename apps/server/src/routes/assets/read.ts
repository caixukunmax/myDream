import { lstat } from "@mydream/file";
import { sendFile } from "@/utils/fileHttp";
import { basename } from "node:path";
import { Router } from "express";
import { z } from "zod";
import u from "@/utils";
import { resourceLibrary } from "@/utils/assets/resourceLibrary";
import { validateFields } from "@/lib/middleware";

const router = Router();

export default router.get("/", validateFields({ path: z.string().min(1).max(4096), download: z.literal("true").optional() }, "query"), async (req, res, next) => {
  const root = await u.assets.getAssetsDirectory();
  const input = req.query.path as string;
  const { directory, path: source } = await u.workspaceFile.resolveWorkspacePath(root, input);
  u.workspaceFile.protectWorkspaceRoot(directory, source);
  const path = input.startsWith("voiceLibrary/media/") ? await resourceLibrary(req)?.resolveFile(input) ?? source : source;
  if (!(await lstat(path)).isFile()) throw Object.assign(new Error("只能读取文件"), { status: 400 });
  if (req.query.download === "true") res.attachment(basename(source));
  res.set({ "Cache-Control": "no-store", "Content-Security-Policy": "sandbox", "X-Content-Type-Options": "nosniff" });
  await sendFile(res, path, { dotfiles: "allow" }, err => { if (err) next(err); });
});

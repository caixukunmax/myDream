import { lstat } from "@mydream/file";
import { basename, extname } from "node:path";
import { Router } from "express";
import { z } from "zod";
import u from "@/utils";
import { resourceLibrary } from "@/utils/assets/resourceLibrary";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";

const router = Router();

export default router.post("/", validateFields({ path: z.string().min(1).max(4096), name: z.string().min(1).max(300).optional() }), async (req, res) => {
  if (!u.workspace.isLocalWorkspaceRequest(req)) throw Object.assign(new Error("仅支持本机页面复制音频素材"), { status: 403 });
  const root = await u.assets.getAssetsDirectory();
  const input = req.body.path;
  const { directory, path: source } = await u.workspaceFile.resolveWorkspacePath(root, input);
  u.workspaceFile.protectWorkspaceRoot(directory, source);
  const path = input.startsWith("voiceLibrary/media/") ? await resourceLibrary(req)?.resolveFile(input) ?? source : source;
  const info = await lstat(path);
  if (!info.isFile() || ![".wav", ".mp3", ".m4a", ".flac", ".ogg", ".aac"].includes(extname(path).toLowerCase())) throw Object.assign(new Error("只能复制音频素材文件"), { status: 400 });
  if (!info.size || info.size > 100 * 1024 * 1024) throw Object.assign(new Error("音频不能为空且不能超过 100 MB"), { status: 400 });
  const text = `myDream:paste-audio:${JSON.stringify({ path: req.body.path, name: req.body.name ?? basename(path) })}`;
  await u.fileClipboard.copyFileToClipboard(path, text);
  res.json(success());
});

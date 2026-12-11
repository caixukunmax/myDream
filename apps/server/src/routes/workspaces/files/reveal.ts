import { stat } from "@toonflow/file";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { Router } from "express";
import { z } from "zod";
import u from "@/utils";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";

const router = Router();

export default router.post("/", validateFields({ directory: z.string().min(1).max(4096), path: z.string().max(4096), openDirectory: z.boolean().optional() }), async (req, res) => {
  const desktop = u.desktop.getDesktopRuntime(req);
  const native = !!desktop || process.platform === "win32" || process.platform === "darwin";
  if (!native || !u.workspace.isLocalWorkspaceRequest(req)) throw Object.assign(new Error("仅支持本机桌面环境打开文件所在位置"), { status: 403 });
  const { path } = await u.workspaceFile.resolveWorkspaceFile(req, req.body.directory, req.body.path);
  const info = await stat(path);
  const openDirectory = req.body.openDirectory === true;
  if (openDirectory && !info.isDirectory()) throw Object.assign(new Error("只能打开文件夹"), { status: 400 });
  if (desktop && !openDirectory) desktop.showItemInFolder(path);
  else {
    const child = process.platform === "win32"
      ? spawn(resolve(process.env.SystemRoot ?? "C:\\Windows", "explorer.exe"), openDirectory ? [path] : ["/select,", path], { windowsHide: false, stdio: "ignore" })
      : process.platform === "darwin" ? spawn("/usr/bin/open", openDirectory ? [path] : ["-R", path], { stdio: "ignore" })
        : spawn("xdg-open", [path], { stdio: "ignore" });
    await new Promise<void>((resolve, reject) => { child.once("error", reject); child.once("spawn", resolve); });
    child.unref();
  }
  res.json(success());
});

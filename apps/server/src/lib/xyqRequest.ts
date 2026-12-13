import type { RequestHandler } from "express";
import u from "@/utils";
import { isEnabled } from "@/utils/multiTenant/mode";

export const xyqRequest: RequestHandler = (req, res, next) => {
  u.mcpControl.assertAppRequest(req);
  if (isEnabled() || !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress ?? "")) {
    throw Object.assign(new Error("小云雀账号仅可从本机应用管理"), { status: 403 });
  }
  res.set("Cache-Control", "no-store");
  next();
};

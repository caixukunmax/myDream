import { Router, raw } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { error, success } from "@/lib/responseFormat";
import { resourceLibrary } from "@/utils/assets/resourceLibrary";

const router = Router();
const query = {
  action: z.enum(["status", "prepare", "import", "clear", "automatic"]),
  group: z.enum(["voices", "directors", "handbook", "videos"]).optional(),
  first: z.coerce.number().int().nonnegative().optional(),
  last: z.coerce.number().int().nonnegative().optional(),
  name: z.string().max(100).optional(),
  enabled: z.enum(["1", "0"]).optional(),
};

export default router.post("/", validateFields(query, "query"), raw({ type: "application/octet-stream", limit: "48mb", inflate: false }), async (req, res) => {
  const library = resourceLibrary(req);
  if (!library) return res.status(404).json(error("此版本未启用按需资源", null, 404));
  const params = z.object(query).parse(req.query);
  const { action, first, last } = params;
  if (action === "status") return res.json(success(await library.status()));
  if (action === "automatic" && params.enabled !== undefined) await library.setAutomatic(params.enabled === "1");
  else if (action === "clear") await library.clear(params.group);
  else if ((action === "prepare" || action === "import") && first !== undefined && last !== undefined && params.name === library.name) {
    if (action === "import" && !Buffer.isBuffer(req.body)) return res.status(400).json(error("请选择离线包", null, 400));
    const controller = new AbortController();
    res.once("close", () => controller.abort());
    await library.prepare(first, last, controller.signal, action === "import" ? req.body : undefined);
  } else return res.status(400).json(error("资源参数无效", null, 400));
  res.json(success());
});

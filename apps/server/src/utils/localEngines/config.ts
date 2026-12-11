import { dirname, isAbsolute, join } from "node:path";
import { randomUUID } from "node:crypto";
import { readFile, writeAtomic } from "@toonflow/file";
import { z } from "zod";
import conf from "@/utils/conf";

export const engineIds = ["comfy", "drama3"] as const;
export type EngineId = typeof engineIds[number];
export function localAddress(value: string) {
  const url = new URL(value);
  const port = Number(url.port || 80);
  if (url.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
    || port < 1 || port > 65535 || url.username || url.password || url.search || url.hash || url.pathname !== "/") throw new Error("引擎地址须为本机 HTTP 地址，例如 http://127.0.0.1:8188");
  return url.origin;
}
const engineConfig = z.strictObject({
  enabled: z.boolean(), baseUrl: z.string().max(256).refine(value => {
    try { localAddress(value); return true; } catch { return false; }
  }, "服务地址须为本机 HTTP 地址，不能包含路径或凭据").transform(localAddress),
  installDir: z.string().max(4096).refine(value => !value || isAbsolute(value), "安装目录须为绝对路径"),
});
export const configSchema = z.strictObject({
  comfy: engineConfig, drama3: engineConfig,
  autoRelease: z.boolean().default(false),
});
export type EngineConfig = z.output<typeof engineConfig>;
export type EnginesConfig = z.output<typeof configSchema>;
const fileSchema = z.strictObject({ revision: z.string(), config: configSchema });
const configPath = join(dirname(conf.path), "localEngines.json");
let saving = Promise.resolve();
export async function getConfig() {
  try { return fileSchema.parse(JSON.parse(await readFile(configPath, "utf8"))); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return { revision: "initial", config: { comfy: { enabled: false, baseUrl: "http://127.0.0.1:8188", installDir: "" },
      drama3: { enabled: false, baseUrl: "http://127.0.0.1:8879", installDir: "" }, autoRelease: false } };
  }
}
export async function saveConfig(config: EnginesConfig, expectedRevision: string) {
  const update = saving.then(async () => {
    if ((await getConfig()).revision !== expectedRevision) throw Object.assign(new Error("引擎配置已变化，请刷新后重试"), { status: 409 });
    const value = { revision: randomUUID(), config: configSchema.parse(config) };
    await writeAtomic(configPath, JSON.stringify(value, null, 2));
    return value;
  });
  saving = update.then(() => {}, () => {});
  return update;
}

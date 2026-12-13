import { createHash, randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { mkdir, readFile, writeAtomic } from "@toonflow/file";
import { z } from "zod";
import conf from "@/utils/conf";

export const xyqDirectory = join(dirname(conf.path), "xyq");
const configPath = join(xyqDirectory, "settings.json");
const schema = z.strictObject({ revision: z.string(), preferenceRevision: z.string().optional(), accessKey: z.string(), browserId: z.string().regex(/^[a-f0-9]{64}$/).optional(), teamId: z.string().regex(/^(0|[1-9]\d*)$/), reuseCanvas: z.boolean().default(true), threadId: z.string().max(512).default("") });
export type XyqConfig = z.infer<typeof schema>;
export const configInput = z.strictObject({ expectedRevision: z.string().min(1), accessKey: z.string().trim().max(4096).refine(value => !/[\s\u0000-\u001f]/.test(value), "Key 不能包含空白字符").optional(), clearKey: z.boolean().optional(), teamId: z.string().max(30).regex(/^(0|[1-9]\d*)$/), reuseCanvas: z.boolean().optional(), threadId: z.string().trim().max(512).optional() });
let saving = Promise.resolve();

export async function getXyqConfig(): Promise<XyqConfig> {
  try { return schema.parse(JSON.parse(await readFile(configPath, "utf8"))); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return { revision: "initial", accessKey: "", teamId: "0", reuseCanvas: true, threadId: "" };
  }
}
export function credentialId(config: XyqConfig) {
  const identity = config.browserId ? "browser\n" + config.browserId : config.accessKey;
  return createHash("sha256").update(`${config.teamId}\n${identity}`).digest("hex");
}
export function publicConfig(config: XyqConfig) { return { revision: config.revision, hasKey: !!config.accessKey, browserLinked: !!config.browserId, teamId: config.teamId, reuseCanvas: config.reuseCanvas, threadId: config.threadId }; }
export function preferenceRevision(config: XyqConfig) { return config.preferenceRevision ?? config.revision; }
export async function saveXyqConfig(input: z.infer<typeof configInput>, browserId?: string) {
  const update = saving.then(async () => {
    const previous = await getXyqConfig();
    if (previous.revision !== input.expectedRevision) throw Object.assign(new Error("小云雀配置已变化，请刷新后重试"), { status: 409 });
    if (input.clearKey && input.accessKey) throw Object.assign(new Error("不能同时填写和清除 Key"), { status: 400 });
    const revision = randomUUID();
    if (browserId && previous.accessKey) throw new Error("请先清除手动设置的 Key，再使用网页授权");
    const config = { revision, preferenceRevision: revision, accessKey: input.clearKey ? "" : input.accessKey || previous.accessKey,
      browserId: input.clearKey || input.accessKey ? undefined : browserId ?? previous.browserId, teamId: input.teamId,
      reuseCanvas: input.reuseCanvas ?? previous.reuseCanvas, threadId: input.threadId ?? previous.threadId };
    if (credentialId(config) !== credentialId(previous) && config.threadId === previous.threadId) config.threadId = "";
    await mkdir(xyqDirectory, { recursive: true, mode: 0o700 });
    await writeAtomic(configPath, JSON.stringify(config, null, 2), { mode: 0o600 });
    return publicConfig(config);
  });
  saving = update.then(() => {}, () => {});
  return update;
}

export async function rememberXyqThread(threadId: string, snapshot: XyqConfig) {
  const update = saving.then(async () => {
    const current = await getXyqConfig();
    if (preferenceRevision(current) !== preferenceRevision(snapshot) || credentialId(current) !== credentialId(snapshot)) return;
    const config = { ...current, preferenceRevision: preferenceRevision(current), revision: randomUUID(), threadId };
    await writeAtomic(configPath, JSON.stringify(config, null, 2), { mode: 0o600 });
  });
  saving = update.then(() => {}, () => {});
  return update;
}

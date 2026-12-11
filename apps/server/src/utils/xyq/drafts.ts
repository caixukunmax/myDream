import { join } from "node:path";
import { readFile, writeAtomic } from "@toonflow/file";
import { z } from "zod";
import { credentialId, xyqDirectory, type XyqConfig } from "./config";

export const draftOutputSchema = z.strictObject({ index: z.number().int().min(0).max(19), outputFile: z.string().min(1).max(4096).optional(), draft: z.boolean().optional(), draftTaskId: z.string().regex(/^[a-zA-Z0-9_-]{1,256}$/).optional() });
const draftRecordSchema = z.strictObject({
  xyqJobId: z.uuid(), credentialId: z.string().regex(/^[a-f0-9]{64}$/), teamId: z.string().regex(/^(0|[1-9]\d*)$/),
  threadId: z.string().regex(/^[a-zA-Z0-9_-]{1,256}$/), runId: z.string().regex(/^[a-zA-Z0-9_-]{1,256}$/),
  outputs: z.array(draftOutputSchema).max(20),
});

export async function saveXyqDraftResults(task: Omit<z.infer<typeof draftRecordSchema>, "outputs">, outputs: z.infer<typeof draftOutputSchema>[]) {
  const value = draftRecordSchema.parse({ ...task, outputs });
  const path = join(xyqDirectory, "jobs", value.xyqJobId, "drafts.json");
  let previous: z.infer<typeof draftRecordSchema> | undefined;
  try { previous = draftRecordSchema.parse(JSON.parse(await readFile(path, "utf8"))); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  if (previous && ["xyqJobId", "credentialId", "teamId", "threadId", "runId"].some(key => previous![key as keyof typeof previous] !== value[key as keyof typeof value])) throw new Error("已保存样片的任务身份发生变化，未覆盖原记录");
  value.outputs = value.outputs.map(output => {
    const saved = output.outputFile ? previous?.outputs.find(item => item.outputFile === output.outputFile) : undefined;
    if (saved?.draftTaskId && output.draftTaskId && saved.draftTaskId !== output.draftTaskId) throw new Error("同一样片文件返回了不同的样片任务 ID，未覆盖原记录");
    return saved ? { ...saved, ...output } : output;
  });
  await writeAtomic(path, JSON.stringify(value, null, 2), { mode: 0o600 });
  return value.outputs;
}

export async function getXyqDraft(sourceJobId: unknown, draftTaskId: unknown, config: XyqConfig) {
  const jobId = z.uuid().parse(sourceJobId), id = z.string().regex(/^[a-zA-Z0-9_-]{1,256}$/).parse(draftTaskId);
  let value: z.infer<typeof draftRecordSchema>;
  try { value = draftRecordSchema.parse(JSON.parse(await readFile(join(xyqDirectory, "jobs", jobId, "drafts.json"), "utf8"))); }
  catch { throw new Error("找不到已保存的样片记录，请从原样片任务恢复；不能用会话、运行或视频资产 ID 替代样片任务 ID"); }
  if (value.xyqJobId !== jobId || value.credentialId !== credentialId(config) || value.teamId !== config.teamId) throw new Error("请恢复生成该样片时使用的小云雀 Key 和空间，再手动转成片");
  if (!value.outputs.some(output => output.draftTaskId === id && output.draft !== false)) throw new Error("样片任务 ID 与已保存的样片不匹配，未提交转成片");
  return { sourceJobId: jobId, draftTaskId: id };
}

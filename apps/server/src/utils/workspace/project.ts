import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { z } from "zod";
import conf from "@/utils/conf";
import { projectData, projectDataSchema, type Stores } from "@/lib/projectData";
import { migrateBinding } from "@/utils/libtv/project";
import { migrateHistory } from "@/utils/media/tasks";
import { lockWorkspaceFiles, resolveWorkspacePath } from "./files";
import { readProjectFile, writeProjectFile } from "./projectFiles";

const schema = z.strictObject({ version: z.literal(1), revision: z.uuid(), data: projectDataSchema });
export const changeSchema = schema.omit({ version: true });

export async function openProject(directory: string, change?: z.infer<typeof changeSchema>) {
  const release = lockWorkspaceFiles([join(directory, ".myDream", "project.json")]);
  try {
    const saved = readProjectFile(directory, "project.json");
    const existing = saved === undefined ? undefined : schema.parse(saved);
    if (change && existing?.revision !== change.revision) {
      throw Object.assign(new Error("项目已被其他窗口修改或移动，请重新打开项目"), { status: 409 });
    }
    const data = change?.data ?? existing?.data ?? projectData((conf.get("settings", {}).stores ?? {}) as Stores, directory);
    for (const folder of data.assets.folders) await resolveWorkspacePath(directory, folder, true);
    if (existing && !change) return existing;
    if (!existing) {
      // 最后提交主文件。中断后重试只补缺失的记录，不覆盖已经迁入的任务。
      await migrateHistory(directory);
      migrateBinding(directory);
    }
    const next = { version: 1, revision: randomUUID(), data };
    writeProjectFile(directory, "project.json", next, !existing);
    return next;
  } finally { release(); }
}

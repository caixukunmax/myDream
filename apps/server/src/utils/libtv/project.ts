import { createHash, randomUUID } from "node:crypto";
import { basename, resolve } from "node:path";
import { z } from "zod";
import conf from "@/utils/conf";
import { localProject, readProjectFile, writeProjectFile } from "@/utils/workspace/projectFiles";
import { validateTool, type LibTvConnection } from "./mcp";

export const libtvProjectId = z.union([z.uuid(), z.string().regex(/^[a-f\d]{32}$/i)]);
const automatic = z.object({
  owner: z.string().min(1), name: z.string().min(1), key: z.uuid(), id: libtvProjectId.optional(),
});
const binding = z.object({
  manual: libtvProjectId.optional(), auto: automatic.optional(),
});
type Binding = z.infer<typeof binding>;
const creating = new Map<string, Promise<string>>();

function hash(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

// 工作区和生成任务均传入服务端解析后的真实目录。显示名只用于首次命名，绝不按名称匹配云端画布。
function projectKey(directory: string) {
  const path = resolve(directory);
  return hash(process.platform === "win32" ? path.toLowerCase() : path);
}

const fileSchema = z.strictObject({ version: z.literal(1), libtv: binding });
function read(directory: string): Binding {
  if (localProject()) {
    const file = readProjectFile(directory, "bindings.json");
    if (file !== undefined) return fileSchema.parse(file).libtv;
    if (readProjectFile(directory, "project.json") !== undefined) return {};
  }
  const saved = conf.get("libtvMcpBindings", {})[projectKey(directory)];
  if (saved === undefined) return {};
  const parsed = binding.safeParse(saved);
  if (!parsed.success) throw new Error("本地 LibTV 项目绑定损坏，已停止自动创建");
  return parsed.data;
}

export function migrateBinding(directory: string) {
  if (!localProject() || readProjectFile(directory, "bindings.json") !== undefined) return;
  const legacy = read(directory);
  if (legacy.manual || legacy.auto) writeProjectFile(directory, "bindings.json", { version: 1, libtv: legacy }, true);
}

function write(directory: string, value: Binding) {
  if (localProject()) {
    writeProjectFile(directory, "bindings.json", fileSchema.parse({ version: 1, libtv: value }));
    return;
  }
  const key = projectKey(directory);
  conf.set("libtvMcpBindings", { ...conf.get("libtvMcpBindings", {}), [key]: binding.parse(value) });
}

export function projectStatus(directory: string) {
  const key = projectKey(directory);
  const state = read(directory);
  return { manual: state.manual ?? "", auto: state.auto?.id ?? "", name: state.auto?.name ?? projectName(directory), pending: creating.has(key) };
}

export function saveManualProject(directory: string, project: string, expected: string) {
  const key = projectKey(directory);
  const state = read(directory);
  if (creating.has(key) || (state.manual ?? "") !== expected) {
    throw Object.assign(new Error("项目绑定正在更新或已更改，请刷新配置后再试"), { status: 409 });
  }
  if (project) state.manual = libtvProjectId.parse(project);
  else delete state.manual;
  write(directory, state);
  return projectStatus(directory);
}

function projectName(directory: string) {
  const stores = conf.get("settings", {}).stores as Record<string, unknown> | undefined;
  const workspace = stores?.["toonflow.projectList"] as { projectList?: { directory: string; name: string }[] } | undefined;
  const name = Array.isArray(workspace?.projectList) ? workspace.projectList.find(item => item?.directory === directory)?.name : undefined;
  const label = (typeof name === "string" && name.trim()) || basename(directory) || "项目";
  return "myDream-" + Array.from(label.replace(/\s+/g, " ")).slice(0, 60).join("");
}

function resultProject(data: Record<string, any>) {
  for (const item of [data, data.result]) {
    const id = item?.projectUuid ?? item?.project_uuid ?? item?.project?.uuid ?? item?.project?.projectUuid
      ?? item?.projectId ?? item?.project_id ?? item?.project?.projectId ?? item?.project?.id;
    const parsed = libtvProjectId.safeParse(id);
    if (parsed.success) return parsed.data;
  }
}

async function createProject(connection: LibTvConnection, directory: string, owner: string) {
  const state = read(directory);
  const pending = state.auto ?? { owner, name: projectName(directory), key: randomUUID() };
  const args = { name: pending.name, idempotencyKey: pending.key, openInBrowser: false };
  validateTool(connection.schemas, "create_project", args);
  // 先落盘再请求。超时、取消或崩溃后用相同名称及幂等键恢复，不再创建第二份。
  if (!state.auto) write(directory, { auto: pending });
  const response = await connection.call("create_project", args, 60000);
  const id = resultProject(response.data ?? response) ?? resultProject(response);
  if (!id) throw new Error("LibTV 未返回有效项目 ID，请重试或手动指定项目");
  write(directory, { auto: { ...pending, id } });
  return id;
}

export function assertTarget(directory: string, project: string) {
  const state = read(directory);
  if ((state.manual ?? state.auto?.id) !== project) throw new Error("LibTV 目标项目已更改，未提交生成");
}

export async function bindProject(connection: LibTvConnection, directory: string, expectedManual: string) {
  const key = projectKey(directory);
  const doctor = await connection.call("doctor", {});
  const identity = (doctor.data ?? doctor).identity;
  const user = identity?.userUuid || identity?.userId;
  if (!user) throw new Error("无法确认 LibTV 账号，请重新登录");
  const owner = hash(String(user));
  const state = read(directory);
  if ((state.manual ?? "") !== expectedManual) throw new Error("LibTV 目标项目已更改，请重新生成");
  let project = state.manual;
  if (!project) {
    if (state.auto && state.auto.owner !== owner) throw new Error("当前项目已关联另一个 LibTV 账号，请切回原账号或手动指定项目");
    project = state.auto?.id;
    if (!project) {
      let request = creating.get(key);
      if (!request) {
        request = createProject(connection, directory, owner).finally(() => creating.delete(key));
        creating.set(key, request);
      }
      project = await request;
    }
  }
  // 每个 MCP 连接分别确认目标项目和编辑权限，失败时禁止回退到其他项目。
  const result = await connection.call("target_project", { projectId: project, openInBrowser: false });
  const data = result.data ?? result;
  const actual = resultProject(data) ?? resultProject(result);
  if (actual?.replaceAll("-", "").toLowerCase() !== project.replaceAll("-", "").toLowerCase() || data.canEdit === false || data.project?.canEdit === false) {
    throw new Error("请确认 LibTV 目标项目 ID 和编辑权限");
  }
  assertTarget(directory, project);
  return { project, identity };
}

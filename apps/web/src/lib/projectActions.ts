import { ElMessageBox } from "element-plus";
import { useWorkspaceStore, type Project } from "@/stores/workspace";
import useWorkspaceFiles from "@/lib/workspaceFiles";

export async function renameProject(project: Project) {
  const workspaceStore = useWorkspaceStore();
  if (workspaceStore.projectOpening) return;
  workspaceStore.projectOpening = true;
  try {
    const result = await ElMessageBox.prompt("请输入项目名称", "重命名项目", { inputValue: project.name, inputValidator: value => !!value?.trim() || "项目名称不能为空", confirmButtonText: "保存", cancelButtonText: "取消" }).catch(() => null);
    if (result) workspaceStore.renameProject(project.directory, result.value);
  } finally { workspaceStore.projectOpening = false; }
}

export async function copyProject(project: Project) {
  const workspaceStore = useWorkspaceStore();
  if (workspaceStore.projectOpening) throw new Error("正在切换项目，请稍候");
  const source = project.directory.replaceAll("\\", "/").replace(/\/+$/, "");
  const index = source.lastIndexOf("/");
  if (index < 0 || /^\/\/[^/]+\/[^/]+$/.test(source)) throw new Error("不能为磁盘或共享根目录创建项目副本，请使用独立的项目文件夹");
  const parent = source.slice(0, index + 1), name = source.slice(index + 1);
  const files = useWorkspaceFiles(parent);
  workspaceStore.projectOpening = true;
  try {
    await workspaceStore.flushProject();
    const names = new Set((await files.list()).entries.map(entry => entry.name.toLocaleLowerCase()));
    let target = `${name} 副本`, count = 2;
    while (names.has(target.toLocaleLowerCase())) target = `${name} 副本 ${count++}`;
    await files.copy(name, target);
    return await workspaceStore.addProject(parent + target, project.name + target.slice(name.length));
  } finally { workspaceStore.projectOpening = false; }
}

export async function editProjectFolder(previous = "") {
  const store = useWorkspaceStore();
  const result = await ElMessageBox.prompt("仅整理本地项目列表，磁盘文件位置保持不变。", previous ? "重命名文件夹" : "新建文件夹", {
    inputValue: previous, inputPlaceholder: "文件夹名称", confirmButtonText: previous ? "保存" : "创建", cancelButtonText: "取消",
    inputValidator(value) {
      const name = value?.trim();
      if (!name || name.length > 48) return "请输入 1 至 48 个字符";
      return name === previous || !store.projectFolders.includes(name) || "文件夹已存在";
    },
  }).catch(() => null);
  if (!result) return;
  const name = result.value.trim();
  store.changeFolder(previous, name);
  return name;
}

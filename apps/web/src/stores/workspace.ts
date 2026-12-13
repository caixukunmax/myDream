import { defineStore } from "pinia";
import { computed, nextTick, ref } from "vue";
import axios from "axios";
import { flushProjectFiles, prepareProject } from "./settings";
import type { AgentAttachment } from "@/components/agent/types";

export type Project = {
  directory: string;
  name: string;
  lastOpenedAt: number;
};
type ProjectDetails = { favorite?: boolean; folder?: string; cover?: string };
export type ProjectSession = { canvasIds: string[]; activeCanvasId: string; selections: Record<string, string[]>; panel: "canvas" | "document" | "materials" | "assets" | "tasks" };

export const useWorkspaceStore = defineStore("workspace", () => {
  const project = ref<Project | null>(null);
  const projectList = ref<Project[]>([]);
  const projectDetails = ref<Record<string, ProjectDetails>>({});
  const removedProjects = ref<Project[]>([]);
  const folderNames = ref<string[]>([]);
  // 兼容旧版仅在项目上记录的分组，移出最后一个项目后也保留空文件夹。
  const projectFolders = computed(() => [...new Set(folderNames.value.concat(projectList.value.flatMap(({ directory }) => {
    const folder = projectDetails.value[directory]?.folder;
    return folder ? [folder] : [];
  })))].sort((a, b) => a.localeCompare(b)));
  function changeFolder(previous: string, name: string) {
    if (previous === name) return;
    const next = projectFolders.value.filter(item => item !== previous);
    if (name && !next.includes(name)) next.push(name);
    folderNames.value = next;
    if (previous) {
      for (const details of Object.values(projectDetails.value)) {
        if (details.folder === previous) details.folder = name;
      }
    }
  }
  function updateProjectDetails(directory: string, patch: ProjectDetails) {
    if (projectList.value.some(item => item.directory === directory)) {
      if ("folder" in patch) folderNames.value = projectFolders.value;
      projectDetails.value[directory] = { ...projectDetails.value[directory], ...patch };
    }
  }
  const openedDirectories = ref<string[]>([]);
  const projectSessions = ref<Record<string, ProjectSession>>({});
  const projectOpening = ref(false);
  const projectSwitching = ref(false);
  let beforeProjectChange: (() => Promise<void>) | undefined;
  const openedProjects = computed(() => [...new Set([...openedDirectories.value, ...(project.value ? [project.value.directory] : [])])]
    .map(directory => projectList.value.find(item => item.directory === directory) ?? { directory, name: directory.split(/[\\/]/).filter(Boolean).at(-1) || directory, lastOpenedAt: 0 }));
  function registerBeforeProjectChange(handler: () => Promise<void>) {
    beforeProjectChange = handler;
    return () => { if (beforeProjectChange === handler) beforeProjectChange = undefined; };
  }
  function rememberSession(directory: string, session: ProjectSession) {
    projectSessions.value = { ...projectSessions.value, [directory]: session };
  }
  function closeProjectTab(directory: string) {
    openedDirectories.value = openedProjects.value.map(item => item.directory).filter(path => path !== directory);
    if (project.value?.directory === directory) project.value = null;
  }
  function getProjectSession(directory: string): ProjectSession | undefined {
    const value = projectSessions.value[directory];
    if (!value || !Array.isArray(value.canvasIds)) return;
    return { canvasIds: [...new Set(value.canvasIds.filter(id => typeof id === "string"))], activeCanvasId: typeof value.activeCanvasId === "string" ? value.activeCanvasId : "",
      selections: Object.fromEntries(Object.entries(value.selections ?? {}).filter(([, ids]) => Array.isArray(ids)).map(([id, ids]) => [id, ids.filter(nodeId => typeof nodeId === "string")])),
      panel: value.panel === "document" || value.panel === "materials" || value.panel === "assets" || value.panel === "tasks" ? value.panel : "canvas" };
  }
  const projectLoading = ref(false);
  const projectLoadingDrawn = ref(false);
  const projectLoadingVisible = ref(false);
  const pendingAgentMessage = ref<{ directory: string; prompt: string; attachments?: AgentAttachment[]; model: string; reasoningEffort: string } | null>(null);
  // 白模预演打开过的场景文件夹，与普通项目列表分开；最近打开的排在最前。
  const sceneList = ref<Project[]>([]);

  // directory 须为服务端规范化后的目录，避免同一文件夹不同写法重复入列。
  function addScene(directory: string) {
    const existing = sceneList.value.find(item => item.directory === directory);
    const name = existing?.name || directory.split(/[\\/]/).filter(Boolean).at(-1) || directory;
    sceneList.value = [{ directory, name, lastOpenedAt: Date.now() }, ...sceneList.value.filter(item => item.directory !== directory)];
  }

  function renameScene(path: string, name: string) {
    const target = sceneList.value.find(item => item.directory === path);
    if (target && name.trim()) target.name = name.trim();
  }

  // 只从列表移除，不删除场景文件夹。
  function removeScene(path: string) {
    sceneList.value = sceneList.value.filter(item => item.directory !== path);
  }

  async function addProject(path: string, name?: string, signal?: AbortSignal, previousDirectory = path) {
    const { data } = await axios.get<{ code: number; data?: { directory: string }; message?: string }>("/api/workspaces/check", {
      params: { directory: path }, headers: { "x-toonflow-workspace": "1" }, signal,
    });
    signal?.throwIfAborted();
    if (data.code !== 200 || !data.data?.directory) throw new Error(data.message || "工作目录校验失败");
    const checkedDirectory = data.data.directory;
    const saved = await prepareProject(checkedDirectory);
    signal?.throwIfAborted();
    const existing = projectList.value.find(project => project.directory === previousDirectory)
      ?? projectList.value.find(project => project.directory === checkedDirectory)
      ?? removedProjects.value.find(project => project.directory === checkedDirectory);
    removedProjects.value = removedProjects.value.filter(item => item.directory !== checkedDirectory);
    if (previousDirectory !== checkedDirectory && projectDetails.value[previousDirectory]) {
      projectDetails.value[checkedDirectory] ??= projectDetails.value[previousDirectory];
      delete projectDetails.value[previousDirectory];
    }
    if (saved) {
      projectDetails.value[checkedDirectory] = saved.details;
      if (saved.session) projectSessions.value[checkedDirectory] = saved.session;
      else delete projectSessions.value[checkedDirectory];
    }
    const added = { directory: checkedDirectory, name: name?.trim() || saved?.name || existing?.name || checkedDirectory.split(/[\\/]/).filter(Boolean).at(-1) || checkedDirectory, lastOpenedAt: Date.now() };
    projectList.value = [
      added,
      ...projectList.value.filter(item => item.directory !== previousDirectory && item.directory !== checkedDirectory),
    ];
    return added;
  }

  async function flushProject() { await beforeProjectChange?.(); await flushProjectFiles(); }

  async function openProject(path: string, previousDirectory = path, signal?: AbortSignal, refresh = false) {
    if (projectOpening.value) throw new Error("正在切换项目，请稍候");
    projectOpening.value = true;
    try {
      const next = await addProject(path, undefined, signal, previousDirectory);
      if (next.directory === project.value?.directory && beforeProjectChange && !refresh) return;
      await flushProject();
      signal?.throwIfAborted();
      // 先卸载旧工作区，再修改单例目录，避免卸载时的保存落入另一个项目。
      projectSwitching.value = true;
      await nextTick();
      openedDirectories.value = [...new Set([...openedProjects.value.map(item => item.directory).filter(directory => directory !== previousDirectory || directory === next.directory), next.directory])];
      project.value = next;
      pendingAgentMessage.value = null;
    } finally { projectSwitching.value = false; projectOpening.value = false; }
  }

  function closeProject() {
    if (project.value) closeProjectTab(project.value.directory);
    project.value = null;
    pendingAgentMessage.value = null;
    projectLoading.value = false;
  }

  function renameProject(path: string, name: string) {
    const target = projectList.value.find(item => item.directory === path);
    if (!target || !name.trim()) return;
    target.name = name.trim();
    if (project.value?.directory === path) project.value = target;
  }

  function removeProject(path: string) {
    const item = projectList.value.find(entry => entry.directory === path);
    if (!item) return;
    folderNames.value = projectFolders.value;
    removedProjects.value.unshift(item);
    closeProjectTab(path);
    projectList.value = projectList.value.filter(item => item.directory !== path);
    if (project.value?.directory === path) project.value = null;
  }

  function restoreProject(path: string) {
    const item = removedProjects.value.find(entry => entry.directory === path);
    if (!item) return;
    if (!projectList.value.some(entry => entry.directory === path)) projectList.value.unshift(item);
    removedProjects.value = removedProjects.value.filter(entry => entry.directory !== path);
  }

  return { folderNames, changeFolder, removedProjects, restoreProject, getProjectSession, project, projectList, projectDetails, projectFolders, updateProjectDetails, openedProjects, openedDirectories, projectSessions, projectOpening, projectSwitching, registerBeforeProjectChange, flushProject, rememberSession, closeProjectTab, sceneList, projectLoading, projectLoadingDrawn, projectLoadingVisible, pendingAgentMessage, addProject, addScene, renameScene, removeScene, openProject, closeProject, renameProject, removeProject };
}, {
  persist: {
    key: "toonflow.projectList",
    pick: ["project", "projectList", "projectDetails", "folderNames", "removedProjects", "sceneList", "openedDirectories", "projectSessions"],
  },
});

import { appProduct } from "@toonflow/server/product";
import { deviceStores, projectData, restoreProjectData, type ProjectData, type Stores } from "@toonflow/server/projectData";
import { ElMessage } from "element-plus";
import http from "@/lib/http";
import { actualPlatform } from "@/lib/platform";

type Manifest = { data: ProjectData; revision: string };
const snapshots = new Map<string, { revision: string; saved: string }>();
const enabled = appProduct.localOnly && !actualPlatform.isRemoteConnection && !actualPlatform.isMobile;

export async function loadProjectFile(directory: string, stores: Stores) {
  if (!enabled) return;
  const manifest = await http<Manifest>({ method: "POST", url: "/api/workspaces/project", data: { directory }, timeout: 120000 });
  restoreProjectData(stores, directory, manifest.data);
  snapshots.set(directory, { revision: manifest.revision, saved: JSON.stringify(manifest.data) });
  return manifest.data;
}

export async function loadProjectFiles(settings: Record<string, unknown>) {
  if (!enabled || settings.multiTenantEnabled) return;
  const stores = settings.stores as Stores | undefined;
  const projects = stores?.["toonflow.projectList"];
  if (!stores || !projects) return;
  // 离线磁盘不阻止启动，原有列表保留供用户重新定位。
  for (const { directory, name } of [...projects.projectList, ...(projects.removedProjects ?? [])]) {
    try { await loadProjectFile(directory, stores); }
    catch (error) {
      if ((error as { status?: number }).status !== 404) ElMessage.warning(name + " 的项目数据未加载，请检查文件夹权限和 .myDream 文件");
    }
  }
}

export async function saveProjectFiles(settings: Record<string, unknown>) {
  const stores = settings.stores as Stores | undefined;
  const projects = stores?.["toonflow.projectList"];
  if (!stores || !projects || !snapshots.size) return;
  for (const { directory } of projects.projectList) {
    const snapshot = snapshots.get(directory);
    if (!snapshot) continue;
    const data = projectData(stores, directory);
    const saved = JSON.stringify(data);
    if (snapshot.saved === saved) continue;
    const result = await http<Manifest>({ method: "POST", url: "/api/workspaces/project",
      data: { directory, change: { revision: snapshot.revision, data } } });
    snapshot.revision = result.revision;
    snapshot.saved = saved;
  }
}

export function deviceSettings(settings: Record<string, unknown>) {
  if (!settings.stores || !snapshots.size) return settings;
  return { ...settings, stores: deviceStores(settings.stores as Stores, new Set(snapshots.keys())) };
}

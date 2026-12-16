import { defineStore } from "pinia";
import { reactive } from "vue";
import axios from "axios";
import { projectTagsSchema, type ProjectTag } from "@mydream/tool-canvas/runtime";
import useWorkspaceFiles from "@/lib/workspaceFiles";

type TagState = { tags: ProjectTag[]; ready: boolean; error: string };
const catalogPath = ".myDreamTags.json";
const initialTags: ProjectTag[] = [
  { id: "needsWork", name: "待完善", color: "#eab968" },
  { id: "needsReview", name: "待审核", color: "#f69c42" },
  { id: "needsChanges", name: "需修改", color: "#ef6262" },
  { id: "approved", name: "已定稿", color: "#77b255" },
  { id: "alternative", name: "备选", color: "#9b7be7" },
];

export const useProjectTagsStore = defineStore("projectTags", () => {
  const projects = reactive(new Map<string, TagState>());
  const loads = new Map<string, Promise<void>>();
  const queues = new Map<string, Promise<unknown>>();
  const revisions = new Map<string, number>();
  function state(directory: string) {
    if (!projects.has(directory)) projects.set(directory, { tags: [], ready: false, error: "" });
    return projects.get(directory)!;
  }
  async function read(directory: string) {
    const files = useWorkspaceFiles(directory);
    try {
      const snapshot = await files.readTextSnapshot(catalogPath, { maxBytes: 65536 });
      return { tags: projectTagsSchema.parse(JSON.parse(snapshot.text)).tags, snapshot };
    } catch (error) {
      if (!axios.isAxiosError(error) || error.response?.status !== 404) throw error;
      try {
        const old = await files.readTextSnapshot(".toonflowTags.json", { maxBytes: 65536 });
        return { tags: projectTagsSchema.parse(JSON.parse(old.text)).tags, snapshot: undefined };
      } catch (cause) {
        if (!axios.isAxiosError(cause) || cause.response?.status !== 404) throw cause;
        return { tags: initialTags.map(tag => ({ ...tag })), snapshot: undefined };
      }
    }
  }
  function load(directory: string, refresh = false): Promise<void> {
    if (!directory) return Promise.resolve();
    if (loads.has(directory)) return loads.get(directory)!;
    if (state(directory).ready && !refresh) return Promise.resolve();
    const revision = revisions.get(directory) ?? 0;
    const pending = read(directory).then(result => {
      if (revision === (revisions.get(directory) ?? 0)) Object.assign(state(directory), { tags: result.tags, ready: true, error: "" });
    }).catch(error => {
      state(directory).error = error instanceof Error ? error.message : "标签读取失败";
      throw error;
    }).finally(() => loads.delete(directory));
    loads.set(directory, pending);
    return pending;
  }
  function importTags(directory: string, definitions: ProjectTag[], preserveIds = false) {
    const run = (queues.get(directory) ?? Promise.resolve()).catch(() => {}).then(async () => {
      const current = await read(directory);
      const tags = current.tags.map(tag => ({ ...tag }));
      const mapping = new Map<string, string>();
      for (const definition of definitions) {
        const matching = tags.find(tag => tag.name.toLocaleLowerCase() === definition.name.toLocaleLowerCase());
        const existing = preserveIds ? tags.find(tag => tag.id === definition.id) : matching;
        if (matching && matching.id !== existing?.id && preserveIds) throw new Error("已有同名标签，请使用其 ID");
        if (existing) {
          if (preserveIds) Object.assign(existing, definition);
          mapping.set(definition.id, existing.id);
        } else {
          const added = { ...definition, id: preserveIds ? definition.id : crypto.randomUUID() };
          tags.push(added);
          mapping.set(definition.id, added.id);
        }
      }
      const catalog = projectTagsSchema.parse({ version: 1, tags });
      const files = useWorkspaceFiles(directory);
      if (current.snapshot) await files.writeTextSnapshot(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`, current.snapshot);
      else await files.writeJson(catalogPath, catalog, true);
      revisions.set(directory, (revisions.get(directory) ?? 0) + 1);
      Object.assign(state(directory), { tags: catalog.tags, ready: true, error: "" });
      return mapping;
    });
    queues.set(directory, run);
    return run;
  }
  async function save(directory: string, input: { id?: string; name: string; color: string }) {
    await load(directory, true);
    if (input.id && !state(directory).tags.some(tag => tag.id === input.id)) throw new Error("标签不存在，请刷新后重试");
    const existing = state(directory).tags.find(tag => tag.name.toLocaleLowerCase() === input.name.trim().toLocaleLowerCase());
    const id = input.id ?? existing?.id ?? crypto.randomUUID();
    await importTags(directory, [{ id, name: input.name, color: input.color }], true);
    return state(directory).tags.find(tag => tag.id === id)!;
  }
  return { state, load, save, importTags };
});

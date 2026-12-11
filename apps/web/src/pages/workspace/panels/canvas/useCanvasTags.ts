import { computed, watch } from "vue";
import { ElMessage } from "element-plus";
import { useVueFlow } from "@vue-flow/core";
import { canvasSchemas } from "@toonflow/tool-canvas/runtime";
import { useProjectTagsStore } from "@/stores/projectTags";

export function useCanvasTags(options: {
  directory(): string;
  binding(): string;
  batch(action: () => Promise<void>): Promise<void>;
  assertIdle(): void;
}) {
  const flow = useVueFlow();
  const catalog = useProjectTagsStore();
  const state = computed(() => catalog.state(options.directory()));
  watch(options.directory, directory => {
    if (directory) void catalog.load(directory).catch(error => ElMessage.error(error instanceof Error ? error.message : "标签读取失败"));
  }, { immediate: true });
  async function ready(refresh = false) {
    const directory = options.directory(), binding = options.binding();
    if (!directory || !binding) throw new Error("请先打开画布");
    await catalog.load(directory, refresh);
    if (directory !== options.directory() || binding !== options.binding()) throw new Error("画布已切换，请重新操作标签");
    return directory;
  }
  async function assign(nodeIds: string[], add: string[], remove: string[]) {
    const args = canvasSchemas.setNodeTags.parse({ nodeIds, add, remove });
    await ready();
    options.assertIdle();
    const available = new Set(state.value.tags.map(tag => tag.id));
    if ([...args.add, ...args.remove].some(id => !available.has(id))) throw new Error("标签不存在，请刷新后重试");
    const changes = [...new Set(args.nodeIds)].map(id => {
      const node = flow.findNode(id);
      if (!node) throw new Error(`节点不存在：${id}`);
      const current: string[] = Array.isArray(node.data.tagIds) ? node.data.tagIds.filter((id: unknown): id is string => typeof id === "string") : [];
      const tagIds = [...new Set([...current.filter(id => !args.remove.includes(id)), ...args.add])];
      if (tagIds.length > 32) throw new Error("单个节点最多添加 32 个标签");
      return { node, tagIds };
    });
    await options.batch(async () => {
      for (const { node, tagIds } of changes) flow.updateNodeData(node.id, { tagIds });
    });
  }
  async function save(input: { id?: string; name: string; color: string }) {
    const args = canvasSchemas.saveProjectTag.parse(input);
    const directory = await ready();
    return catalog.save(directory, args);
  }
  return { state, ready, assign, save };
}
export type CanvasTags = ReturnType<typeof useCanvasTags>;

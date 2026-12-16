import { nextTick } from "vue";
import type { useVueFlow } from "@vue-flow/core";
import { graphlib, layout } from "@dagrejs/dagre";
import { getSelectionTree } from "./selectionNodes";
import { edgePadding } from "@/lib/canvasLayouts";
import { generalSettings } from "@/stores/settings";
import { headingHeight, packFlows } from "./arrangeLayout";

export async function arrangeCanvas(flow: ReturnType<typeof useVueFlow>, signal?: AbortSignal, getNodes = () => flow.getNodes.value) {
  signal?.throwIfAborted();
  await nextTick();
  signal?.throwIfAborted();
  flow.updateNodeInternals(getNodes().map((node) => node.id));
  await nextTick();
  signal?.throwIfAborted();

  const allNodes = getNodes();
  const nodes = allNodes.filter((node) => !node.parentNode);
  const snapshot = nodes.map((node) => ({ id: node.id, position: { ...node.position } }));
  if (!nodes.length) return { snapshot, viewport: { ...flow.viewport.value }, arrangedNodeIds: [] };
  for (const node of nodes) {
    if (node.draggable === false) throw new Error(`节点 ${node.id} 不允许移动`);
    const { width, height } = node.dimensions;
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      throw new Error(`节点 ${node.id} 尚未完成尺寸测量，请等待节点显示后重试`);
    }
    if (!Number.isFinite(node.position.x) || !Number.isFinite(node.position.y)) {
      throw new Error(`节点 ${node.id} 的位置无效`);
    }
  }

  const graph = new graphlib.Graph();
  const arrangeGap = generalSettings.value.canvasArrangeSpacing;
  const ranksep = arrangeGap.horizontal + (arrangeGap.extraForEdges ? edgePadding : 0);
  graph.setGraph({ rankdir: "LR", rankalign: "top", nodesep: arrangeGap.vertical, ranksep, edgesep: 16 });
  graph.setDefaultEdgeLabel(() => ({}));
  const byId = new Map(nodes.map(node => [node.id, node]));
  nodes.forEach(node => graph.setNode(node.id, { width: node.dimensions.width, height: node.dimensions.height + headingHeight(node) }));
  const rootIds = new Map<string, string>();
  for (const node of getSelectionTree(allNodes, allNodes)) {
    const rootId = node.parentNode ? rootIds.get(node.parentNode) : node.id;
    if (rootId) rootIds.set(node.id, rootId);
  }
  flow.getEdges.value.forEach((edge) => {
    const source = rootIds.get(edge.source);
    const target = rootIds.get(edge.target);
    if (source && target && source !== target) graph.setEdge(source, target);
  });
  const groups = graphlib.alg.components(graph).map(ids => {
    // 独立节点无需逐个过滤整张图和运行分层布局。
    if (ids.length === 1) {
      const id = ids[0]!;
      const { width, height } = graph.node(id);
      return { width, height, members: [{ id, x: 0, y: 0 }] };
    }
    const members = new Set(ids);
    const subgraph = graph.filterNodes(id => members.has(id));
    subgraph.setGraph({ ...graph.graph() });
    layout(subgraph);
    return {
      members: ids.map(id => {
        const node = subgraph.node(id);
        return { id, x: node.x - node.width / 2, y: node.y - node.height / 2 };
      }),
      width: subgraph.graph().width as number,
      height: subgraph.graph().height as number,
    };
  });
  const { width, height } = flow.dimensions.value;
  const aspectRatio = width > 0 && height > 0 ? Math.max(0.75, Math.min(2, width / height)) : 1.6;
  const offsets = packFlows(groups, aspectRatio, arrangeGap);
  const origin = { x: Math.min(...nodes.map(node => node.position.x)), y: Math.min(...nodes.map(node => node.position.y - headingHeight(node))) };
  const positions = groups.flatMap((group, index) => {
    const offset = offsets[index]!;
    return group.members.map(({ id, x, y }) => {
      const position = { x: origin.x + offset.x + x, y: origin.y + offset.y + y + headingHeight(byId.get(id)!) };
      if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) throw new Error(`节点 ${id} 的排列位置无效`);
      return { id, position };
    });
  });
  positions.forEach(({ id, position }) => flow.updateNode(id, { position }));
  await nextTick();
  signal?.throwIfAborted();
  await flow.fitView({ duration: 0, nodes: allNodes.map(node => node.id) });
  signal?.throwIfAborted();
  return { snapshot, viewport: { ...flow.viewport.value }, arrangedNodeIds: nodes.map((node) => node.id) };
}

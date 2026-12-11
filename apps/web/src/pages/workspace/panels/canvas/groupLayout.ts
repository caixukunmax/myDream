import type { GraphNode, XYPosition } from "@vue-flow/core";
import { getSelectionTree } from "./selectionNodes";

export type GroupLayout = { enabled: boolean; direction: "compact"; gap: number; order: string[]; width: number; height: number };
export type GroupInsertion = { index: number };
export type GroupRect = XYPosition & { width: number; height: number };

export function readGroupLayout(group: GraphNode): GroupLayout {
  const value = group.data?.groupLayout;
  // 旧布局以当前视觉顺序迁移，固定列数和列归属不再参与排布。
  const savedOrder: unknown[] = value?.direction === "compact" && Array.isArray(value?.order) ? value.order : [];
  const style = typeof group.style === "function" ? group.style(group) : group.style;
  const frameWidth = typeof style?.width === "number" ? style.width : typeof style?.width === "string" && style.width.endsWith("px") ? Number.parseFloat(style.width) : group.dimensions.width;
  const width = value?.enabled === true && value?.direction === "compact" && typeof value.width === "number" ? value.width : frameWidth;
  const frameHeight = typeof style?.height === "number" ? style.height : typeof style?.height === "string" && style.height.endsWith("px") ? Number.parseFloat(style.height) : group.dimensions.height;
  const height = value?.enabled === true && typeof value?.height === "number" ? value.height : frameHeight;
  const gap = typeof value?.gap === "number" && Number.isInteger(value.gap) && value.gap >= 0 && value.gap <= 1000 ? value.gap : 16;
  return { enabled: value?.enabled === true, direction: "compact", gap: value?.direction !== "compact" && gap === 80 ? 16 : gap,
    order: [...new Set(savedOrder.filter((id): id is string => typeof id === "string"))],
    width: Number.isFinite(width) && width >= 120 && width <= 20000 ? width : 320,
    height: Number.isFinite(height) && height >= 80 && height <= 20000 ? height : 240 };
}

export function groupMembers(nodes: GraphNode[], group: GraphNode) {
  const layout = readGroupLayout(group);
  const order = new Map(layout.order.map((id, index) => [id, index]));
  return nodes.filter(node => node.parentNode === group.id).sort((a, b) => {
    if (order.has(a.id) || order.has(b.id)) return (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity);
    return a.position.y - b.position.y || a.position.x - b.position.x;
  });
}

export function saveGroupLayout(group: GraphNode, layout: GroupLayout) {
  if (JSON.stringify(group.data.groupLayout) !== JSON.stringify(layout)) group.data.groupLayout = layout;
}

export function worldPosition(node: GraphNode, nodes: GraphNode[]): XYPosition {
  const point = { ...node.position };
  const visited = new Set([node.id]);
  let parent = nodes.find(item => item.id === node.parentNode);
  while (parent && !visited.has(parent.id)) {
    visited.add(parent.id);
    point.x += parent.position.x;
    point.y += parent.position.y;
    parent = nodes.find(item => item.id === parent!.parentNode);
  }
  return point;
}

export function nodeRect(node: GraphNode, nodes: GraphNode[]): GroupRect {
  return { ...worldPosition(node, nodes), width: node.dimensions.width || 240, height: node.dimensions.height || 160 };
}

export function containsPoint(rect: GroupRect, point: XYPosition) {
  return point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height;
}

export function findGroupAt(nodes: GraphNode[], point: XYPosition, excluded: GraphNode[] = [], rectangles?: Map<string, GroupRect>) {
  const forbidden = new Set(getSelectionTree(excluded, nodes).map(node => node.id));
  const depth = (node: GraphNode) => {
    const visited = new Set([node.id]);
    let parent = nodes.find(item => item.id === node.parentNode);
    while (parent && !visited.has(parent.id)) {
      visited.add(parent.id);
      parent = nodes.find(item => item.id === parent!.parentNode);
    }
    return visited.size;
  };
  return nodes.filter(node => node.type === "canvasGroup" && !node.hidden && !forbidden.has(node.id)
    && containsPoint(rectangles?.get(node.id) ?? nodeRect(node, nodes), point)).sort((a, b) => depth(b) - depth(a)
      || nodeRect(a, nodes).width * nodeRect(a, nodes).height - nodeRect(b, nodes).width * nodeRect(b, nodes).height)[0];
}

export function reparentNode(node: GraphNode, parent: GraphNode | undefined, point: XYPosition, nodes: GraphNode[]) {
  if (parent && getSelectionTree([node], nodes).some(item => item.id === parent.id)) throw new Error("不能把分组移入自身或子组");
  const origin = parent ? worldPosition(parent, nodes) : { x: 0, y: 0 };
  node.parentNode = parent?.id;
  node.position = { x: point.x - origin.x, y: point.y - origin.y };
  node.extent = undefined;
  node.expandParent = false;
}

export function groupInsertion(nodes: GraphNode[], group: GraphNode, point: XYPosition, excluded = new Set<string>()): GroupInsertion {
  const members = groupMembers(nodes, group).filter(node => !excluded.has(node.id));
  let insertion = { index: members.length, distance: Infinity };
  members.forEach((node, index) => {
    const rect = nodeRect(node, nodes);
    const x = Math.max(rect.x, Math.min(point.x, rect.x + rect.width));
    const y = Math.max(rect.y, Math.min(point.y, rect.y + rect.height));
    const anchors = [
      { x: rect.x, y, index }, { x, y: rect.y, index },
      { x: rect.x + rect.width, y, index: index + 1 }, { x, y: rect.y + rect.height, index: index + 1 },
    ];
    for (const anchor of anchors) {
      const distance = (point.x - anchor.x) ** 2 + (point.y - anchor.y) ** 2;
      if (distance < insertion.distance) insertion = { index: anchor.index, distance };
    }
  });
  return { index: insertion.index };
}

export function insertMembers(nodes: GraphNode[], group: GraphNode, members: GraphNode[], index: number) {
  const layout = readGroupLayout(group);
  const ids = new Set(members.map(node => node.id));
  const order = groupMembers(nodes, group).map(node => node.id).filter(id => !ids.has(id));
  order.splice(Math.max(0, Math.min(order.length, index)), 0, ...members.map(node => node.id));
  saveGroupLayout(group, { ...layout, order });
}

export function arrangeGroup(nodes: GraphNode[], group: GraphNode, options: { order?: GraphNode[]; floating?: Set<string>; resize?: boolean; force?: boolean } = {}) {
  const layout = readGroupLayout(group);
  const members = options.order ?? groupMembers(nodes, group);
  if ((!layout.enabled && !options.force) || members.some(node => !Number.isFinite(node.dimensions.width) || !Number.isFinite(node.dimensions.height) || node.dimensions.width <= 0 || node.dimensions.height <= 0)) return new Map<string, GroupRect>();
  const floating = options.floating ?? new Set<string>();
  const top = !layout.enabled && options.force ? 40 : 24;
  const padding = 24;
  const frameWidth = Math.max(layout.width, ...members.map(node => node.dimensions.width + padding * 2));
  const frameHeight = Math.max(layout.height, ...members.map(node => node.dimensions.height + top + 32));
  let right = frameWidth;
  let bottom = frameHeight;
  const slots = new Map<string, GroupRect>();
  // ACT: 优先放入给定宽高，再按组框比例选择离左上最近的空位；放不下时最小化扩框面积。
  // 启发式不保证全局最优装箱。最坏 O(n³)，适用于常见几十个节点的组；超大组可升级空间索引。
  for (const node of members) {
    const { width, height } = node.dimensions;
    const placed = [...slots.values()].sort((a, b) => a.y - b.y || a.x - b.x);
    const candidates = [...new Set([padding, ...placed.map(rect => rect.x + rect.width + layout.gap)])].sort((a, b) => a - b);
    let x = padding;
    let y = Infinity;
    let expansion = Infinity;
    let distance = Infinity;
    for (const candidate of candidates) {
      let candidateY = top;
      for (const rect of placed) {
        if (candidate < rect.x + rect.width + layout.gap - 0.001 && candidate + width + layout.gap > rect.x + 0.001
          && candidateY < rect.y + rect.height + layout.gap - 0.001 && candidateY + height + layout.gap > rect.y + 0.001) {
          candidateY = rect.y + rect.height + layout.gap;
        }
      }
      const candidateExpansion = Math.max(right, candidate + width + padding) * Math.max(bottom, candidateY + height + 32);
      const candidateDistance = ((candidate - padding) / (frameWidth - padding * 2)) ** 2 + ((candidateY - top) / (frameHeight - top - 32)) ** 2;
      if (candidateExpansion < expansion || candidateExpansion === expansion && (candidateDistance < distance || candidateDistance === distance && (candidateY < y || candidateY === y && candidate < x))) {
        x = candidate;
        y = candidateY;
        expansion = candidateExpansion;
        distance = candidateDistance;
      }
    }
    slots.set(node.id, { x, y, width, height });
    if (!floating.has(node.id) && (node.position.x !== x || node.position.y !== y)) node.position = { x, y };
    bottom = Math.max(bottom, y + height + 32);
    right = Math.max(right, x + width + padding);
  }
  if (options.resize !== false) {
    const style = typeof group.style === "function" ? group.style(group) : group.style;
    if (group.dimensions.width !== right || group.dimensions.height !== bottom || style?.width !== `${right}px` || style?.height !== `${bottom}px`) {
      group.style = { ...style, width: `${right}px`, height: `${bottom}px` };
      group.dimensions = { width: right, height: bottom };
    }
    saveGroupLayout(group, { ...layout, order: members.map(node => node.id) });
  }
  return slots;
}

export function outsideGroupPosition(node: GraphNode, group: GraphNode, nodes: GraphNode[], preferred?: XYPosition): XYPosition {
  const rect = nodeRect(group, nodes);
  const current = preferred ?? worldPosition(node, nodes);
  const { width, height } = nodeRect(node, nodes);
  const ignored = new Set(getSelectionTree([node], nodes).map(item => item.id));
  let ancestor = nodes.find(item => item.id === group.parentNode);
  while (ancestor && !ignored.has(ancestor.id)) {
    ignored.add(ancestor.id);
    ancestor = nodes.find(item => item.id === ancestor!.parentNode);
  }
  const obstacles = nodes.filter(item => !item.hidden && !ignored.has(item.id)).map(item => nodeRect(item, nodes));
  const free = (point: XYPosition) => obstacles.every(other => point.x + width + 16 <= other.x || point.x >= other.x + other.width + 16
    || point.y + height + 16 <= other.y || point.y >= other.y + other.height + 16);
  if (preferred && free(preferred)) return preferred;
  const candidates: XYPosition[] = [];
  for (let step = 0; step < 32; step++) for (const shift of step ? [-step * 80, step * 80] : [0]) {
    candidates.push({ x: rect.x - width - 32, y: current.y + shift }, { x: rect.x + rect.width + 32, y: current.y + shift },
      { x: current.x + shift, y: rect.y - height - 32 }, { x: current.x + shift, y: rect.y + rect.height + 32 });
  }
  candidates.sort((a, b) => (a.x - current.x) ** 2 + (a.y - current.y) ** 2 - (b.x - current.x) ** 2 - (b.y - current.y) ** 2);
  return candidates.find(free) ?? { x: Math.max(rect.x + rect.width, ...obstacles.map(item => item.x + item.width)) + 32, y: current.y };
}

import { nextTick, onScopeDispose, provide, ref, shallowRef, watch } from "vue";
import type { GraphNode, XYPosition, useVueFlow } from "@vue-flow/core";
import { ElMessage, ElMessageBox } from "element-plus";
import { fitGroupBounds, getSelectionRoots, getSelectionTree } from "./selectionNodes";
import { arrangeGroup, findGroupAt, groupMembers, insertMembers, groupInsertion, nodeRect, outsideGroupPosition, readGroupLayout, reparentNode, saveGroupLayout, worldPosition, type GroupInsertion, type GroupLayout, type GroupRect } from "./groupLayout";
import { groupTypes, type GroupType } from "./groupTypes";

type NodeSnapshot = { node: GraphNode; position: XYPosition; parentNode?: string; style: GraphNode["style"]; dimensions: GraphNode["dimensions"]; layout: unknown };
type DragState = { roots: GraphNode[]; snapshot: NodeSnapshot[]; rectangles: Map<string, GroupRect>; target?: GraphNode; index: number; cancelled: boolean; binding: string; origin: XYPosition };

export function useCanvasGroups(flow: ReturnType<typeof useVueFlow>, options: {
  binding(): string;
  batch(action: () => Promise<void>): Promise<void>;
  applying(): boolean;
  isPersistent(node: GraphNode): boolean;
}) {
  const busy = ref(false);
  const indicator = shallowRef<(GroupRect & { label: string }) | undefined>();
  const targetId = ref("");
  let dragState: DragState | undefined;
  let pending = Promise.resolve();
  let dragCompletion: ReturnType<typeof Promise.withResolvers<void>> | undefined;
  let confirming = false;
  let epoch = 0;
  const nodes = () => flow.getNodes.value.filter(options.isPersistent);
  const sortNodes = () => flow.setNodes([...getSelectionTree(nodes(), nodes()), ...flow.getNodes.value.filter(node => !options.isPersistent(node))]);
  const find = (id: string) => {
    const node = flow.findNode(id);
    if (!node) throw new Error(`节点不存在：${id}`);
    return node;
  };
  function assertIdle() { if (busy.value) throw new Error("请先完成当前分组拖拽或确认操作"); }
  function reconcile() {
    if (busy.value || options.applying()) return;
    for (const group of getSelectionTree(nodes(), nodes()).reverse().filter(node => node.type === "canvasGroup")) {
      if (readGroupLayout(group).enabled) arrangeGroup(nodes(), group);
      else fitGroupBounds(nodes(), new Set([group]));
    }
  }
  async function change(action: () => void | Promise<void>) {
    assertIdle();
    await options.batch(async () => {
      await action();
      await nextTick();
      reconcile();
    });
  }
  function groupAt(point: XYPosition, excluded: GraphNode[] = []) { return findGroupAt(nodes(), point, excluded); }
  async function create(position: XYPosition, label: string, groupType?: GroupType) {
    const id = crypto.randomUUID();
    await change(() => {
      flow.addNodes({ id, type: "canvasGroup", position, style: { width: "320px", height: "240px" }, connectable: false, expandParent: false,
        data: { label, ...(groupType ? { groupType } : {}) } });
    });
    return id;
  }
  function syncOrder(group?: GraphNode) {
    if (group?.type === "canvasGroup") saveGroupLayout(group, { ...readGroupLayout(group), order: groupMembers(nodes(), group).map(node => node.id) });
  }
  function adopt(members: GraphNode[], group: GraphNode, insertion: GroupInsertion) {
    const previous = new Set(members.map(node => flow.findNode(node.parentNode ?? "")));
    const points = members.map(node => worldPosition(node, nodes()));
    members.forEach((node, offset) => reparentNode(node, group, points[offset]!, nodes()));
    insertMembers(nodes(), group, members, insertion.index);
    previous.forEach(old => { if (old !== group) syncOrder(old); });
    // Vue Flow 要求父节点在子节点之前，数组顺序不作为排列顺序。
    sortNodes();
  }
  function created(id: string, point: XYPosition, parentId?: string) {
    assertIdle();
    const node = find(id);
    const group = parentId ? find(parentId) : groupAt(point, [node]);
    if (!group) return;
    if (group.type !== "canvasGroup") throw new Error("目标不是节点组");
    adopt([node], group, groupInsertion(nodes(), group, point, new Set([id])));
    reconcile();
  }
  function copied(copies: { id: string; sourceId: string }[]) {
    assertIdle();
    for (const copy of copies) {
      const node = flow.findNode(copy.id);
      const source = flow.findNode(copy.sourceId);
      const group = node?.parentNode && flow.findNode(node.parentNode);
      if (!node || !source || !group || source.parentNode !== group.id) continue;
      const siblings = groupMembers(nodes(), group).filter(item => item.id !== node.id);
      insertMembers(nodes(), group, [node], Math.max(0, siblings.findIndex(item => item.id === source.id) + 1));
    }
    reconcile();
  }
  async function configure(groupId: string, patch: Partial<Pick<GroupLayout, "enabled" | "gap" | "width" | "height">>, once = false) {
    if (patch.gap !== undefined && (!Number.isInteger(patch.gap) || patch.gap < 0 || patch.gap > 1000)) throw new Error("节点间距必须是 0 到 1000 的整数");
    if (patch.width !== undefined && (!Number.isFinite(patch.width) || patch.width < 120 || patch.width > 20000)) throw new Error("分组宽度须为 120 到 20000 的有限数值");
    if (patch.height !== undefined && (!Number.isFinite(patch.height) || patch.height < 80 || patch.height > 20000)) throw new Error("分组高度须为 80 到 20000 的有限数值");
    await change(() => {
      const group = find(groupId);
      if (group.type !== "canvasGroup") throw new Error("目标不是节点组");
      const layout = readGroupLayout(group);
      const members = groupMembers(nodes(), group);
      if (once && members.some(node => !Number.isFinite(node.dimensions.width) || !Number.isFinite(node.dimensions.height) || node.dimensions.width <= 0 || node.dimensions.height <= 0)) throw new Error("节点尚未完成尺寸测量，请稍后再整理");
      if (!layout.enabled && patch.enabled) {
        members.sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
        if (members.length) {
          // 自由组与自动组的顶部留白不同，切换时保持内容左上角的画布位置。
          const dx = Math.min(...members.map(node => node.position.x)) - 24;
          const dy = Math.min(...members.map(node => node.position.y)) - 24;
          group.position = { x: group.position.x + dx, y: group.position.y + dy };
          members.forEach(node => { node.position = { x: node.position.x - dx, y: node.position.y - dy }; });
        }
      }
      const nextLayout = { ...layout, ...patch, order: members.map(node => node.id) };
      if (!nextLayout.enabled && (patch.width !== undefined || patch.height !== undefined)) {
        const style = typeof group.style === "function" ? group.style(group) : group.style;
        group.style = { ...style, width: `${nextLayout.width}px`, height: `${nextLayout.height}px` };
        group.dimensions = { width: nextLayout.width, height: nextLayout.height };
      }
      saveGroupLayout(group, nextLayout);
      if (once) {
        arrangeGroup(nodes(), group, { force: true });
        fitGroupBounds(nodes(), new Set([group]), { shrink: true });
        saveGroupLayout(group, readGroupLayout(group));
      }
    });
  }
  function resizeFrame(groupId: string, width: number, height: number) {
    assertIdle();
    const group = find(groupId);
    const layout = readGroupLayout(group);
    if (group.type !== "canvasGroup" || !layout.enabled) throw new Error("请先开启自动排列再调整组框");
    if (!Number.isFinite(width) || !Number.isFinite(height)) throw new Error("分组宽高必须是有限数值");
    saveGroupLayout(group, { ...layout, width: Math.max(120, Math.min(20000, Math.round(width))), height: Math.max(80, Math.min(20000, Math.round(height))) });
    arrangeGroup(nodes(), group);
  }
  async function setType(groupId: string, groupType: GroupType | null) {
    if (groupType !== null && !groupTypes.some(type => type.value === groupType)) throw new Error("组类型必须为角色、地图或道具");
    await change(() => {
      const group = find(groupId);
      if (group.type !== "canvasGroup") throw new Error("目标不是节点组");
      if (groupType === null) delete group.data.groupType;
      else group.data.groupType = groupType;
    });
  }
  async function reorder(groupId: string, nodeIds: string[], index: number) {
    await change(() => {
      const group = find(groupId);
      if (group.type !== "canvasGroup" || !readGroupLayout(group).enabled) throw new Error("请先开启目标组的自动排列");
      const members = nodeIds.map(find);
      if (members.some(node => node.parentNode !== groupId)) throw new Error("只能对同组的直接成员排序");
      insertMembers(nodes(), group, members, index);
    });
  }
  function releaseMembers(members: GraphNode[], preferred?: Map<string, XYPosition>) {
    for (const node of members) {
      const group = flow.findNode(node.parentNode ?? "");
      if (group?.type !== "canvasGroup") continue;
      const parent = flow.findNode(group.parentNode ?? "");
      const point = outsideGroupPosition(node, group, nodes(), preferred?.get(node.id));
      reparentNode(node, parent, point, nodes());
      syncOrder(group);
      if (parent?.type === "canvasGroup") {
        const siblings = groupMembers(nodes(), parent).filter(item => item.id !== node.id);
        insertMembers(nodes(), parent, [node], Math.max(0, siblings.findIndex(item => item.id === group.id) + 1));
      }
    }
  }
  async function detach(nodeIds: string[]) {
    await change(() => releaseMembers(getSelectionRoots(nodeIds.map(find), nodes())));
  }
  function move(moves: { nodeId: string; position: XYPosition }[]) {
    assertIdle();
    const planned = moves.map(item => {
      const node = find(item.nodeId);
      if (node.draggable === false) throw new Error(`节点不允许移动：${node.id}`);
      const parent = flow.findNode(node.parentNode ?? "");
      const origin = parent ? worldPosition(parent, nodes()) : { x: 0, y: 0 };
      const point = { x: origin.x + item.position.x, y: origin.y + item.position.y };
      const target = groupAt(point, [node]);
      if (parent?.type === "canvasGroup" && target !== parent) throw new Error("移出或跨组请先调用 detachGroupNodes；组内排序使用 reorderGroupNodes");
      return { ...item, node, parent, point, target };
    });
    for (const item of planned) {
      if (item.target && (item.target !== item.parent || readGroupLayout(item.target).enabled)) {
        adopt([item.node], item.target, groupInsertion(nodes(), item.target, item.point, new Set([item.node.id])));
      } else item.node.position = { ...item.position };
    }
    reconcile();
  }
  function restore(state: DragState, includeDragged: boolean) {
    const dragged = new Set(state.roots.map(node => node.id));
    for (const saved of state.snapshot) {
      if (flow.findNode(saved.node.id) !== saved.node || !includeDragged && dragged.has(saved.node.id)) continue;
      saved.node.position = { ...saved.position };
      saved.node.parentNode = saved.parentNode;
      if (saved.node.type === "canvasGroup") {
        saved.node.style = typeof saved.style === "object" ? { ...saved.style } : saved.style;
        saved.node.dimensions = { ...saved.dimensions };
        if (saved.layout === undefined) delete saved.node.data.groupLayout;
        else saved.node.data.groupLayout = structuredClone(saved.layout);
      }
    }
  }
  function startDrag(event: MouseEvent | TouchEvent, dragged: GraphNode[]) {
    if (busy.value) return;
    const roots = getSelectionRoots(dragged, nodes());
    if (!roots.length) return;
    const parent = flow.findNode(roots[0]!.parentNode ?? "");
    if (parent && roots.every(node => node.parentNode === parent.id)) {
      const order = new Map(groupMembers(nodes(), parent).map((node, index) => [node.id, index]));
      roots.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    }
    const point = "touches" in event ? event.touches[0] : event;
    if (!point) return;
    dragState = { roots, snapshot: nodes().map(node => ({ node, position: { ...node.position }, parentNode: node.parentNode,
      style: typeof node.style === "object" ? { ...node.style } : node.style, dimensions: { ...node.dimensions },
      layout: node.data.groupLayout === undefined ? undefined : JSON.parse(JSON.stringify(node.data.groupLayout)) })),
      rectangles: new Map(nodes().filter(node => node.type === "canvasGroup").map(node => [node.id, nodeRect(node, nodes())])),
      index: 0, cancelled: false, binding: options.binding(), origin: flow.screenToFlowCoordinate({ x: point.clientX, y: point.clientY }) };
    dragCompletion = Promise.withResolvers<void>();
    busy.value = true;
  }
  function updateDrag(event: MouseEvent | TouchEvent) {
    const state = dragState;
    if (!state) return;
    if (state.cancelled) return restore(state, true);
    restore(state, false);
    const cursor = "touches" in event ? event.touches[0] : event;
    if (!cursor) return;
    const point = flow.screenToFlowCoordinate({ x: cursor.clientX, y: cursor.clientY });
    state.target = findGroupAt(nodes(), point, state.roots, state.rectangles);
    targetId.value = state.target?.id ?? "";
    indicator.value = undefined;
    const excluded = new Set(state.roots.map(node => node.id));
    if (!state.target) return;
    const insertion = groupInsertion(nodes(), state.target, point, excluded);
    state.index = insertion.index;
    if (!readGroupLayout(state.target).enabled) return;
    const order = groupMembers(nodes(), state.target).filter(node => !excluded.has(node.id));
    order.splice(state.index, 0, ...state.roots);
    const slots = arrangeGroup(nodes(), state.target, { order, floating: excluded, resize: false });
    const slot = slots.get(state.roots[0]!.id);
    if (slot) {
      const origin = worldPosition(state.target, nodes());
      indicator.value = { ...slot, x: origin.x + slot.x, y: origin.y + slot.y,
        label: state.roots.length > 1 ? `插入 ${state.roots.length} 个节点` : "插入到这里" };
    }
  }
  function stopDrag(event: MouseEvent | TouchEvent) {
    const state = dragState;
    if (!state) return pending;
    updateDrag(event);
    dragState = undefined;
    const currentEpoch = epoch;
    const completion = dragCompletion;
    pending = (async () => {
      const positions = new Map(state.roots.map(node => [node.id, worldPosition(node, nodes())]));
      const leaving = state.roots.filter(node => node.parentNode && node.parentNode !== state.target?.id);
      let accepted = !state.cancelled;
      try {
        if (accepted && leaving.length) {
          confirming = true;
          const target = state.target ? `移入“${state.target.data.label || "目标组"}”` : "脱离当前组";
          accepted = await ElMessageBox.confirm(`是否将${state.roots.length > 1 ? `这 ${state.roots.length} 个节点` : `“${state.roots[0]!.data.label || "节点"}”`}${target}？`, "确认分组变更", {
            confirmButtonText: state.target ? "移入目标组" : "脱离组", cancelButtonText: "留在原组", closeOnClickModal: false,
            distinguishCancelAndClose: true,
          }).then(() => true, () => false);
        }
        if (currentEpoch !== epoch || state.binding !== options.binding()) return;
        restore(state, true);
        if (!accepted || state.roots.some(node => flow.findNode(node.id) !== node)) return;
        if (state.target && flow.findNode(state.target.id) === state.target) {
          for (const node of state.roots) reparentNode(node, state.target, positions.get(node.id)!, nodes());
          insertMembers(nodes(), state.target, state.roots, state.index);
          for (const saved of state.snapshot) if (saved.node.type === "canvasGroup" && saved.node !== state.target) syncOrder(saved.node);
        } else {
          releaseMembers(leaving, positions);
          for (const node of state.roots.filter(item => !leaving.includes(item))) node.position = positions.get(node.id)!;
        }
        sortNodes();
      } catch (error) {
        if (currentEpoch === epoch) restore(state, true);
        ElMessage.error(error instanceof Error ? error.message : "分组操作失败");
      } finally {
        if (currentEpoch === epoch) {
          confirming = false;
          indicator.value = undefined;
          targetId.value = "";
          busy.value = false;
          reconcile();
          await nextTick();
        }
        completion?.resolve();
        if (dragCompletion === completion) dragCompletion = undefined;
      }
    })();
    return pending;
  }
  function escape(event: KeyboardEvent) {
    if (event.key !== "Escape" || !dragState) return;
    event.preventDefault();
    dragState.cancelled = true;
    restore(dragState, true);
    indicator.value = undefined;
    targetId.value = "";
  }
  const stopWatch = watch(() => [options.applying(), nodes().map(node => [node.id, node.parentNode, node.type,
    node.dimensions.width, node.dimensions.height, node.dragging, node.resizing,
    node.parentNode ? node.position.x : undefined, node.parentNode ? node.position.y : undefined,
    node.type === "canvasGroup" ? JSON.stringify(node.data.groupLayout) : ""])], () => {
      if (nodes().some(node => node.dragging || node.resizing)) return;
      reconcile();
    }, { flush: "post" });
  const stopBinding = watch(options.binding, () => {
    epoch++;
    dragCompletion?.resolve();
    dragCompletion = undefined;
    dragState = undefined;
    busy.value = false;
    indicator.value = undefined;
    targetId.value = "";
    if (confirming) ElMessageBox.close();
  });
  document.addEventListener("keydown", escape, true);
  onScopeDispose(() => {
    epoch++;
    dragCompletion?.resolve();
    stopWatch(); stopBinding();
    document.removeEventListener("keydown", escape, true);
    if (confirming) ElMessageBox.close();
  });
  const actions = { busy, targetId, indicator, assertIdle, groupAt, create, created, copied, configure, resizeFrame, setType, reorder, detach, move,
    startDrag, updateDrag, stopDrag, reconcile, settled: () => dragCompletion?.promise ?? pending };
  provide("canvasGroupActions", actions);
  return actions;
}

export type CanvasGroupActions = ReturnType<typeof useCanvasGroups>;

import type { NodeData } from "@toonflow/nodes-scaffold/connection";
import { isNodeOutput } from "@toonflow/nodes-scaffold/values";

export const nodeImageDragType = "application/toonflow-node-image";

export function startNodeImageDrag(event: DragEvent, node: { id: string; data: NodeData }, canvasId: string) {
  const handle = node.data.handles?.find(handle => {
    const output = node.data.outputs?.[handle.id];
    return handle.type === "source" && isNodeOutput(output) && output.dataType === "IMAGE";
  });
  if (!event.dataTransfer || !handle) return event.preventDefault();
  event.dataTransfer.effectAllowed = "link";
  event.dataTransfer.setData(nodeImageDragType, JSON.stringify({ canvasId, source: node.id, sourceHandle: handle.id }));
}

export function readNodeImageDrag(event: DragEvent, canvasId: string) {
  try {
    const value = JSON.parse(event.dataTransfer?.getData(nodeImageDragType) ?? "");
    if (value?.canvasId !== canvasId || typeof value.source !== "string" || !value.source || typeof value.sourceHandle !== "string" || !value.sourceHandle) return;
    return encodeURIComponent(JSON.stringify([value.source, value.sourceHandle]));
  } catch { return; }
}

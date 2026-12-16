import type { GraphNode } from "@vue-flow/core";

// 普通节点的标题已计入尺寸，组标题在边框上方。
export function headingHeight(node: GraphNode) {
  return node.type === "canvasGroup" ? 30 : 0;
}

// 每条连通流程作为一个整体，在当前轮廓上优先选最靠上、其次最靠左的空位。
// 间距只附在右侧和底部，避免相邻节点重复留白。
export function packFlows(groups: { width: number; height: number }[], aspectRatio: number, arrangeGap: { horizontal: number; vertical: number }) {
  const boxes = groups.map(group => ({
    width: group.width + arrangeGap.horizontal,
    height: group.height + arrangeGap.vertical,
  }));
  const area = boxes.reduce((sum, box) => sum + box.width * box.height, 0);
  const meanWidth = boxes.reduce((sum, box) => sum + box.width, 0) / boxes.length;
  const limit = Math.max(...boxes.map(box => box.width), Math.sqrt(area * aspectRatio) + meanWidth / 2);
  // 轮廓是从左到右连续、不重叠的水平区间，始终覆盖整行。
  const spans = [{ start: 0, end: limit, bottom: 0 }];
  return boxes.map(box => {
    let first = 0, last = 0, y = Infinity;
    for (const [index, span] of spans.entries()) {
      const end = span.start + box.width;
      if (end > limit) break;
      if (span.bottom >= y) continue;
      let floor = span.bottom, right = index;
      while (spans[right]!.end < end) {
        floor = Math.max(floor, spans[++right]!.bottom);
      }
      if (floor >= y) continue;
      first = index;
      last = right;
      y = floor;
      if (y === 0) break;
    }
    const x = spans[first]!.start;
    const end = x + box.width;
    const tail = spans[last]!;
    const replacement = [{ start: x, end, bottom: y + box.height }];
    if (tail.end > end) replacement.push({ ...tail, start: end });
    spans.splice(first, last - first + 1, ...replacement);
    return { x, y };
  });
}

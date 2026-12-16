import { markMessages } from "@toonflow/i18n";

export const canvasLayouts = markMessages({
  desktop: { label: "桌面工作台", shortName: "", side: true, centerControls: true, cornerSearch: false, agent: "beside", primary: ["add", "pointer", "search", "assets"], controls: ["view", "zoom"] },
  default: {
    label: "默认", shortName: "", side: false, centerControls: false, cornerSearch: false, agent: "beside",
    primary: ["add", "pointer", "search", "help"], controls: ["assets", "view", "zoom"],
  },
  sideSearch: {
    label: "侧栏搜索", shortName: "TN", side: true, centerControls: false, cornerSearch: false, agent: "bottomRight",
    primary: ["add", "search", "assets", "pointer"], controls: ["view", "zoom", "help"],
  },
  centerControls: {
    label: "居中视图栏", shortName: "UD", side: true, centerControls: true, cornerSearch: true, agent: "bottomRight",
    primary: ["add", "assets", "help"], controls: ["pointer", "zoom", "view"],
  },
  zoomFirst: {
    label: "缩放优先", shortName: "LJ", side: true, centerControls: false, cornerSearch: false, agent: "topRight",
    primary: ["add", "assets", "search", "pointer"], controls: ["zoom", "view", "help"],
  },
  pointerFirst: {
    label: "指针优先", shortName: "PT", side: true, centerControls: false, cornerSearch: false, agent: "topRight",
    primary: ["pointer", "add", "search", "assets"], controls: ["zoom", "view", "help"],
  },
  compactTools: {
    label: "紧凑侧栏", shortName: "SK", side: true, centerControls: false, cornerSearch: false, agent: "topRight",
    primary: ["add", "assets"], controls: ["view", "pointer", "zoom", "search", "help"],
  },
  cornerSearch: {
    label: "右上搜索", shortName: "KL", side: true, centerControls: false, cornerSearch: true, agent: "bottomRight",
    primary: ["assets", "add", "help"], controls: ["pointer", "view", "zoom"],
  },
} as const);

export type CanvasLayoutMode = keyof typeof canvasLayouts;

export const defaultArrangeSpacing = { horizontal: 56, vertical: 24, extraForEdges: true };
export const maxArrangeGap = 500;
export const edgePadding = 16;

export function resolveArrangeSpacing(value: unknown) {
  const spacing = value && typeof value === "object" ? value as Record<string, unknown> : {};
  function gap(axis: "horizontal" | "vertical") {
    const amount = spacing[axis];
    return typeof amount === "number" && Number.isFinite(amount)
      ? Math.min(maxArrangeGap, Math.max(0, Math.round(amount))) : defaultArrangeSpacing[axis];
  }
  return { horizontal: gap("horizontal"), vertical: gap("vertical"), extraForEdges: spacing.extraForEdges !== false };
}

const legacyModes = new Map<string, CanvasLayoutMode>([
  ["A", "default"], ["B", "sideSearch"], ["C", "centerControls"], ["D", "pointerFirst"],
]);

export function resolveCanvasLayout(value: unknown): CanvasLayoutMode {
  if (typeof value !== "string") return "default";
  if (Object.hasOwn(canvasLayouts, value)) return value as CanvasLayoutMode;
  return legacyModes.get(value) ?? "default";
}

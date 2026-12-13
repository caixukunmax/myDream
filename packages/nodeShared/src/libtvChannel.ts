export const libtvProviders = ["libtvMcp", "libtv"] as const;
export function isLibTv(id: string) {
  return id === "libtvMcp" || id === "libtv";
}

// 只合并同类型、同一官方 modelKey 的选项。已选择的节点保留原通道和能力，避免改变目标项目。
export function libtvOptions<T>(items: readonly T[], key: (item: T) => string, priority: (item: T) => number) {
  const models = new Map<string, T>();
  for (const item of items) {
    const id = key(item);
    const current = models.get(id);
    if (!current || priority(item) > priority(current)) models.set(id, item);
  }
  return [...models.values()];
}

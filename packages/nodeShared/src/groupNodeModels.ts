import type { NodeAiModel } from "@toonflow/nodes-scaffold/nodeAi";
import { isLibTv, libtvOptions } from "./libtvChannel";

export function groupNodeModels<T extends Pick<NodeAiModel, "providerId" | "providerLabel" | "modelId"> & { type?: string }>(models: readonly T[], selected?: T) {
  const libtv = (item: T) => !!item.type && isLibTv(item.providerId);
  return [...Map.groupBy(models, item => libtv(item) ? "libtv" : item.providerId)].map(([id, items]) => {
    if (!libtv(items[0]!)) return { id, label: items[0]!.providerLabel, models: items };
    return { id, label: "LibTV", models: libtvOptions(items, item => JSON.stringify([item.type, item.modelId]),
      item => item === selected ? 2 : Number(item.providerId === "libtvMcp")) };
  }).sort((left, right) => Number(right.id.toLowerCase() === "toonflow") - Number(left.id.toLowerCase() === "toonflow"));
}

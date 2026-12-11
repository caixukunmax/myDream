export const groupTypes = [
  { value: "character", label: "角色" },
  { value: "map", label: "地图" },
  { value: "prop", label: "道具" },
] as const;

export type GroupType = typeof groupTypes[number]["value"];

export type ResourceGroup = "directors" | "voices" | "handbook" | "videos";

export type ResourceEntry = {
  path: string;
  group: ResourceGroup;
  offset: number;
  length: number;
  digest: string;
  size: number;
  hash: string;
};

export type ResourceManifest = { name: string; size: number; entries: ResourceEntry[] };

export type ResourceStatus = {
  name: string;
  size: number;
  automatic: boolean;
  offline: boolean;
  entries: (Pick<ResourceEntry, "group" | "offset" | "length" | "size"> & { state: "existing" | "cached" | "missing" })[];
};

export type ResourceDownload = (name: string, start: number, length: number, signal: AbortSignal) => Promise<Uint8Array>;

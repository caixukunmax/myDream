export type LocalEngineId = "comfy" | "drama3";
export interface LocalEngineConfig { enabled: boolean; baseUrl: string; installDir: string }
export interface LocalEnginesConfig { comfy: LocalEngineConfig; drama3: LocalEngineConfig; autoRelease: boolean }
export interface LocalEngineStatus {
  engineId: LocalEngineId; baseUrl: string; enabled: boolean; up: boolean; busy: boolean;
  running: number; queued: number; modelLoaded?: boolean;
  gpus: { name: string; total: number; free: number }[];
  message: string; phase: string; canManage: boolean; pending: number;
  resourcePolicy?: { since: number; released: boolean; message: string };
}
export interface LocalEnginesStatus {
  revision: string; config: LocalEnginesConfig; engines: LocalEngineStatus[];
  queue: { id: string; engineId: LocalEngineId; label: string; at: number; phase: "queued" | "running" }[];
  memory: { total: number; free: number };
}

export type MediaTaskSummary = {
  taskId: string;
  state: "running" | "interrupted" | "succeeded" | "failed" | "cancelled";
  active: boolean;
  createdAt: number;
  updatedAt: number;
  mediaType?: "image" | "video" | "audio";
  nodeId?: string;
  canvasPath?: string;
  modelId?: string;
  providerId?: string;
  message?: string;
  resultCount: number;
  media?: { files: { path: string; mimeType: string }[]; prompt?: string; parameters: string[] };
};
export type MediaTaskPage = { items: MediaTaskSummary[]; total: number; offset: number; limit: number; unreadable: number };

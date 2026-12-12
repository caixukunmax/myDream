import { inject, onScopeDispose } from "vue";

export type PromptLibraryKind = "text" | "image" | "video" | "audio";
export type PromptLibraryRequest = {
  kind: PromptLibraryKind;
  label: string;
  text: string;
  available: () => boolean;
  apply: (text: string, mode: "insert" | "replace") => Promise<void> | void;
};
export type PromptLibrarySave = { title: string; text: string; kind: PromptLibraryKind };
export type PromptLibraryController = { open(request?: PromptLibraryRequest): void; save?(request: PromptLibrarySave): Promise<void> };

export function usePromptLibrary() {
  const controller = inject<PromptLibraryController | undefined>("promptLibrary", undefined);
  let alive = true;
  onScopeDispose(() => { alive = false; });
  return {
    available: !!controller,
    canSave: !!controller?.save,
    async save(request: PromptLibrarySave) {
      if (!controller?.save || !alive) throw new Error("当前页面不支持保存提示词");
      await controller.save(request);
    },
    open(request?: PromptLibraryRequest) {
      if (!controller || !alive) return;
      controller.open(request ? { ...request, available: () => alive && request.available() } : undefined);
    },
  };
}

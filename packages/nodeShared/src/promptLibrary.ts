import { inject, onScopeDispose } from "vue";

export type PromptLibraryKind = "text" | "image" | "video" | "audio";
export type PromptLibraryRequest = {
  kind: PromptLibraryKind;
  label: string;
  text: string;
  available: () => boolean;
  apply: (text: string, mode: "insert" | "replace") => Promise<void> | void;
};
export type PromptLibraryController = { open(request?: PromptLibraryRequest): void };

export function usePromptLibrary() {
  const controller = inject<PromptLibraryController | undefined>("promptLibrary", undefined);
  let alive = true;
  onScopeDispose(() => { alive = false; });
  return {
    available: !!controller,
    open(request?: PromptLibraryRequest) {
      if (!controller || !alive) return;
      controller.open(request ? { ...request, available: () => alive && request.available() } : undefined);
    },
  };
}

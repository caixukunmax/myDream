import { onScopeDispose, ref, watch } from "vue";
import { ElMessage } from "element-plus";

export default function usePanelFullscreen(active: () => boolean) {
  const fullscreen = ref(false), fullscreenBusy = ref(false);
  function sync() { if (document.fullscreenElement !== document.documentElement) fullscreen.value = false; }
  async function exit() {
    if (!fullscreen.value) return;
    try {
      if (document.fullscreenElement === document.documentElement) await document.exitFullscreen();
      fullscreen.value = false;
    } catch (cause) { ElMessage.error(cause instanceof Error ? cause.message : "退出全屏失败"); }
  }
  async function toggleFullscreen() {
    if (fullscreenBusy.value) return;
    fullscreenBusy.value = true;
    try {
      if (fullscreen.value) await exit();
      else {
        await document.documentElement.requestFullscreen();
        fullscreen.value = document.fullscreenElement === document.documentElement;
        if (!active()) await exit();
      }
    } catch (cause) { ElMessage.error(cause instanceof Error ? cause.message : "无法进入全屏"); }
    finally { fullscreenBusy.value = false; }
  }
  document.addEventListener("fullscreenchange", sync);
  watch(active, value => { if (!value) void exit(); });
  onScopeDispose(() => { document.removeEventListener("fullscreenchange", sync); void exit(); });
  return { fullscreen, fullscreenBusy, toggleFullscreen };
}

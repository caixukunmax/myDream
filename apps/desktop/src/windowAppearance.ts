import { appProduct } from "@toonflow/server/product";
import { dlopen, ptr } from "bun:ffi";
import Electrobun, { type BrowserWindow } from "electrobun/main";

export default function registerWindowAppearance(window: BrowserWindow) {
  if (process.platform !== "win32") return;
  const handle = Number(window.ptr);
  if (!handle) return;
  const dwm = dlopen("dwmapi.dll", {
    DwmSetWindowAttribute: { args: ["u64", "u32", "ptr", "u32"], returns: "i32" },
  });
  const user32 = dlopen("user32.dll", {
    MonitorFromWindow: { args: ["u64", "u32"], returns: "ptr" },
    GetMonitorInfoW: { args: ["ptr", "ptr"], returns: "i32" },
    GetWindowRect: { args: ["u64", "ptr"], returns: "i32" },
    GetClientRect: { args: ["u64", "ptr"], returns: "i32" },
    ClientToScreen: { args: ["u64", "ptr"], returns: "i32" },
    SetWindowPos: { args: ["u64", "u64", "i32", "i32", "i32", "i32", "u32"], returns: "i32" },
    GetForegroundWindow: { args: [], returns: "u64" },
    SendMessageW: { args: ["u64", "u32", "u64", "i64"], returns: "i64" },
  });
  // 自绘标题栏最大化后，客户区可能延伸到任务栏下。按所在屏幕的工作区修正，保留系统边框。
  let fitTimer: ReturnType<typeof setTimeout> | undefined;
  let lastAdjustment = "";
  function fitWorkArea() {
    if (window.isMinimized() || !window.isMaximized()) {
      lastAdjustment = "";
      return;
    }
    const native = user32.symbols;
    const monitor = native.MonitorFromWindow(handle, 2);
    const info = new Int32Array(10);
    info[0] = info.byteLength;
    const frame = new Int32Array(4);
    const client = new Int32Array(4);
    const origin = new Int32Array(2);
    if (!monitor || !native.GetMonitorInfoW(monitor, ptr(info)) || !native.GetWindowRect(handle, ptr(frame))
      || !native.GetClientRect(handle, ptr(client)) || !native.ClientToScreen(handle, ptr(origin))) return;
    const width = info[7]! - info[5]!;
    const height = info[8]! - info[6]!;
    const dx = info[5]! - origin[0]!;
    const dy = info[6]! - origin[1]!;
    if (width <= 0 || height <= 0 || !client[2] || !client[3]) return;
    if (!dx && !dy && client[2] === width && client[3] === height) {
      lastAdjustment = "";
      return;
    }
    const adjustment = [frame, client, origin, info].join("|");
    if (lastAdjustment === adjustment) return;
    lastAdjustment = adjustment;
    // SWP_ASYNCWINDOWPOS | SWP_NOACTIVATE | SWP_NOZORDER，不抢焦点，也不阻塞原生窗口事件。
    native.SetWindowPos(handle, 0, frame[0]! + dx, frame[1]! + dy,
      frame[2]! - frame[0]! + width - client[2], frame[3]! - frame[1]! + height - client[3], 0x4014);
  }
  function scheduleFit() {
    clearTimeout(fitTimer);
    fitTimer = setTimeout(fitWorkArea, 24);
  }
  if (appProduct.localOnly) {
    window.on("resize", scheduleFit);
    window.on("move", scheduleFit);
    window.on("focus", scheduleFit);
    scheduleFit();
  }
  function updateAppearance(event: { data: { detail: unknown } }) {
    const detail = event.data.detail;
    if (!detail || typeof detail !== "object" || !("type" in detail) || detail.type !== "appearance"
      || !("dark" in detail) || typeof detail.dark !== "boolean"
      || !("backgroundColor" in detail) || typeof detail.backgroundColor !== "string" || detail.backgroundColor.length > 128
      || !("textColor" in detail) || typeof detail.textColor !== "string" || detail.textColor.length > 128) return;
    const background = Bun.color(detail.backgroundColor, "[rgb]");
    const text = Bun.color(detail.textColor, "[rgb]");
    if (!background || !text) return;
    const dark = new Int32Array([detail.dark ? 1 : 0]);
    // ACT: 先探测属性 20，失败再回退旧版 Windows 10 的 19；更旧系统保留原生标题栏。
    if (dwm.symbols.DwmSetWindowAttribute(handle, 20, ptr(dark), dark.byteLength) < 0) {
      dwm.symbols.DwmSetWindowAttribute(handle, 19, ptr(dark), dark.byteLength);
    }
    // ACT: 精确颜色仅 Windows 11 支持；Windows 10 保留上面的系统深浅色，亮色恢复系统默认。
    for (const [index, color] of [background, text].entries()) {
      const value = new Uint32Array([detail.dark ? color[0] | color[1] << 8 | color[2] << 16 : 0xffffffff]);
      dwm.symbols.DwmSetWindowAttribute(handle, 35 + index, ptr(value), value.byteLength);
    }
    // ACT: Windows 10 的 DWM 会缓存非客户区样式；仅刷新标题栏激活绘制，不改变窗口焦点或尺寸。
    const active = Number(user32.symbols.GetForegroundWindow()) === handle;
    user32.symbols.SendMessageW(handle, 0x86, active ? 0 : 1, 0);
    user32.symbols.SendMessageW(handle, 0x86, active ? 1 : 0, 0);
  }
  const eventName = `host-message-${window.webview.id}`;
  Electrobun.events.on(eventName, updateAppearance);
  window.on("close", () => {
    clearTimeout(fitTimer);
    for (const name of ["resize", "move", "focus"]) Electrobun.events.off(`${name}-${window.id}`, scheduleFit);
    Electrobun.events.off(eventName, updateAppearance);
    user32.close();
    dwm.close();
  });
}

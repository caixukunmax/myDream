import { dlopen, ptr } from "bun:ffi";
import { createHash } from "node:crypto";
import { resolve } from "node:path";

// 每个数据目录只允许一个桌面进程执行任务。再次启动只通知原窗口，不传入命令或文件。
export function claimWindowsInstance(directory: string, activate: () => void) {
  const key = createHash("sha256").update(resolve(directory).toLowerCase()).digest("hex");
  const name = (kind: string) => Buffer.from(`Local\\myDream-${kind}-${key}\0`, "utf16le");
  const kernel = dlopen("kernel32.dll", {
    CreateMutexW: { args: ["ptr", "i32", "ptr"], returns: "ptr" },
    CreateEventW: { args: ["ptr", "i32", "i32", "ptr"], returns: "ptr" },
    WaitForSingleObject: { args: ["ptr", "u32"], returns: "u32" },
    SetEvent: { args: ["ptr"], returns: "i32" },
    CloseHandle: { args: ["ptr"], returns: "i32" },
  });
  const native = kernel.symbols;
  const mutex = native.CreateMutexW(null, 0, ptr(name("session")));
  const wake = native.CreateEventW(null, 0, 0, ptr(name("wake")));
  if (!mutex || !wake) throw new Error("无法初始化桌面实例");
  const state = native.WaitForSingleObject(mutex, 0);
  if (state === 258) {
    native.SetEvent(wake);
    native.CloseHandle(wake);
    native.CloseHandle(mutex);
    kernel.close();
    return false;
  }
  // 进程退出时系统释放互斥量。上次异常退出后 WAIT_ABANDONED 也表示已取得所有权。
  if (state !== 0 && state !== 128) throw new Error("无法确认桌面实例状态");
  setInterval(() => {
    if (native.WaitForSingleObject(wake, 0) === 0) activate();
  }, 600).unref();
  return true;
}

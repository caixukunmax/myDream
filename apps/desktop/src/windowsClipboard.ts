import { dlopen, ptr } from "bun:ffi";

// 资源管理器的 Ctrl+C 使用 CF_HDROP，通常没有文本或位图。只在锁内复制路径，文件内容稍后读取。
function openClipboardApi() {
  const user = dlopen("user32.dll", {
    IsClipboardFormatAvailable: { args: ["u32"], returns: "i32" },
    OpenClipboard: { args: ["ptr"], returns: "i32" },
    CloseClipboard: { args: [], returns: "i32" },
    GetClipboardData: { args: ["u32"], returns: "ptr" },
    GetClipboardSequenceNumber: { args: [], returns: "u32" },
  });
  const shell = dlopen("shell32.dll", {
    DragQueryFileW: { args: ["ptr", "u32", "ptr", "u32"], returns: "u32" },
  });
  return { ...user.symbols, ...shell.symbols };
}

let clipboardApi: ReturnType<typeof openClipboardApi> | undefined;

export async function readWindowsClipboardFiles(index?: number) {
  const api = clipboardApi ??= openClipboardApi();
  const fileDrop = 15;
  if (!api.IsClipboardFormatAvailable(fileDrop)) return;
  for (let attempt = 0; !api.OpenClipboard(null); attempt++) {
    if (attempt >= 5) throw new Error("剪贴板正在被使用，请稍后再粘贴");
    await Bun.sleep(20);
  }
  try {
    const drop = api.GetClipboardData(fileDrop);
    if (!drop) return;
    const sequence = api.GetClipboardSequenceNumber();
    const count = api.DragQueryFileW(drop, 0xffffffff, null, 0);
    const paths: string[] = [];
    for (let i = index ?? 0; i < count; i++) {
      const length = api.DragQueryFileW(drop, i, null, 0);
      if (!length || length > 32767) throw new Error("剪贴板文件路径无效，请重新复制");
      const buffer = Buffer.alloc((length + 1) * 2);
      if (api.DragQueryFileW(drop, i, ptr(buffer), length + 1) !== length) throw new Error("读取剪贴板文件路径失败");
      paths.push(buffer.toString("utf16le", 0, length * 2));
      if (index !== undefined) break;
    }
    return { sequence, paths };
  } finally {
    api.CloseClipboard();
  }
}

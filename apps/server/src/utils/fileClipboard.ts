import { execFile } from "node:child_process";
import { resolve } from "node:path";

export async function copyFileToClipboard(path: string, text?: string) {
  if (process.platform !== "win32") throw Object.assign(new Error("当前系统暂不支持复制音频文件，请下载后使用"), { status: 501 });
  // ACT: 文件列表是真实系统文件剪贴板；附带文本仅供浏览器不暴露文件时识别本次复制。
  const script = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Windows.Forms
$payload = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())) | ConvertFrom-Json
$files = [Collections.Specialized.StringCollection]::new()
[void]$files.Add($payload.path)
$data = [Windows.Forms.DataObject]::new()
$data.SetFileDropList($files)
if ($payload.text) { $data.SetText($payload.text, [Windows.Forms.TextDataFormat]::UnicodeText) }
$effect = [IO.MemoryStream]::new([byte[]](1, 0, 0, 0))
$data.SetData('Preferred DropEffect', $effect)
try { [Windows.Forms.Clipboard]::SetDataObject($data, $true, 20, 100) }
catch { [Console]::Error.WriteLine($_.Exception.ToString()); exit 1 }
`;
  try {
    await new Promise<void>((done, reject) => {
      const child = execFile(resolve(process.env.SystemRoot ?? "C:\\Windows", "System32/WindowsPowerShell/v1.0/powershell.exe"),
        ["-NoProfile", "-NonInteractive", "-STA", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")],
        { windowsHide: true, timeout: 10000, maxBuffer: 64 * 1024 }, (error, _stdout, stderr) => error ? reject(new Error(stderr.trim() || error.message, { cause: error })) : done());
      child.stdin?.on("error", reject);
      child.stdin?.end(Buffer.from(JSON.stringify({ path, text }), "utf8").toString("base64"));
    });
  } catch (cause) { throw new Error("文件复制到剪贴板失败，请稍后重试", { cause }); }
}

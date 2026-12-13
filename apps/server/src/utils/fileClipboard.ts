import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { mkdir, writeAtomic } from "@toonflow/file";

export async function copyPreviewFile(png: Uint8Array) {
  // 文件粘贴时才读取内容。按图片复用临时文件，避免下一次复制覆盖上一张。
  const directory = resolve(tmpdir(), "myDream", "clipboard");
  const digest = createHash("sha256").update(png).digest("hex").slice(0, 20);
  const path = resolve(directory, "preview-" + digest + ".png");
  await mkdir(directory, { recursive: true });
  await writeAtomic(path, png);
  await copyFileToClipboard(path, undefined, true);
}

export async function copyFileToClipboard(path: string, text?: string, includePng = false) {
  if (process.platform !== "win32") throw Object.assign(new Error("当前系统暂不支持复制文件，请下载后使用"), { status: 501 });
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
if ($payload.includePng) {
  Add-Type -AssemblyName System.Drawing
  $stream = [IO.MemoryStream]::new([IO.File]::ReadAllBytes($payload.path))
  $bitmap = [Drawing.Bitmap]::new($stream)
  $data.SetImage($bitmap)
  $stream.Position = 0
  $data.SetData('PNG', $false, $stream)
}
if ($payload.text) { $data.SetText($payload.text, [Windows.Forms.TextDataFormat]::UnicodeText) }
$effect = [IO.MemoryStream]::new([byte[]](1, 0, 0, 0))
$data.SetData('Preferred DropEffect', $effect)
try {
  [Windows.Forms.Clipboard]::SetDataObject($data, $true, 20, 100)
  if ($payload.includePng -and ![Windows.Forms.Clipboard]::GetFileDropList().Contains($payload.path)) {
    throw 'Clipboard did not retain the file'
  }
}
catch { [Console]::Error.WriteLine($_.Exception.ToString()); exit 1 }
finally {
  if ($bitmap) { $bitmap.Dispose() }
  if ($stream) { $stream.Dispose() }
  $effect.Dispose()
}
`;
  try {
    await new Promise<void>((done, reject) => {
      const child = execFile(resolve(process.env.SystemRoot ?? "C:\\Windows", "System32/WindowsPowerShell/v1.0/powershell.exe"),
        ["-NoProfile", "-NonInteractive", "-STA", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")],
        { windowsHide: true, timeout: 10000, maxBuffer: 64 * 1024 }, (error, _stdout, stderr) => error ? reject(new Error(stderr.trim() || error.message, { cause: error })) : done());
      child.stdin?.on("error", reject);
      child.stdin?.end(Buffer.from(JSON.stringify({ path, text, includePng }), "utf8").toString("base64"));
    });
  } catch (cause) { throw new Error("文件复制到剪贴板失败，请稍后重试", { cause }); }
}

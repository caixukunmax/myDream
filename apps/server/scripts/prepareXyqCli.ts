import { cp, mkdir, readFile, writeAtomic } from "@toonflow/file";
import { dirname, join, resolve } from "node:path";

// 显式执行的供应商准备步骤：在官方 1.0.57 上补齐 thread_id 透传与只读 JSON 查询。
// 不修改全局 CLI；不会在应用启动或正常构建时下载、安装依赖。
const projectDirectory = resolve(import.meta.dir, "../../..");
const packageDirectory = dirname(Bun.resolveSync("@pippit-dev/cli/package.json", resolve(projectDirectory, "apps/server")));
const metadata = JSON.parse(await readFile(join(packageDirectory, "package.json"), "utf8"));
if (metadata.version !== "1.0.57") throw new Error("小云雀 CLI 补丁仅适用于 1.0.57，请先核对上游变更");
const sourceDirectory = join(projectDirectory, "build", "xyqCliSource");
await mkdir(sourceDirectory, { recursive: true });
for (const folder of ["cmd", "internal"]) await cp(join(packageDirectory, folder), join(sourceDirectory, folder), { recursive: true, filter: path => !path.endsWith("_test.go") });
const revision = "2d4f74b63341f8d1c7f1c8b9206672b0a0b951d9";
for (const name of ["go.mod", "go.sum", "main.go"]) {
  const response = await fetch(`https://raw.githubusercontent.com/Pippit-dev/cli/${revision}/${name}`, { redirect: "error", signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`读取官方 ${name} 失败：${response.status}`);
  await writeAtomic(join(sourceDirectory, name), await response.text());
}
async function patchFile(name: string, replacements: [string, string][]) {
  const path = join(sourceDirectory, name);
  let source = (await readFile(path, "utf8")).replaceAll("\r\n", "\n");
  for (const [before, after] of replacements) {
    if (!source.includes(before) || source.indexOf(before) !== source.lastIndexOf(before)) throw new Error(`CLI 源码与固定版本不符：${name}`);
    source = source.replace(before, after);
  }
  await writeAtomic(path, source);
}
for (const kind of ["image", "video"]) {
  await patchFile(`cmd/generate_${kind}/generate_${kind}.go`, [["\tflags := cmd.Flags()", '\tflags := cmd.Flags()\n\tflags.StringVar(&opts.ThreadID, "thread-id", "", "existing thread ID; omit to create a new thread")']]);
  await patchFile(`internal/generate_${kind}/generate_${kind}.go`, [
    ["type Options struct {", "type Options struct {\n\tThreadID string"],
    kind === "image"
      ? ['\tif len(imageAssetIDs) > 0 {\n\t\tbody["asset_ids"]', '\tif strings.TrimSpace(opts.ThreadID) != "" {\n\t\tbody["thread_id"] = strings.TrimSpace(opts.ThreadID)\n\t}\n\tif len(imageAssetIDs) > 0 {\n\t\tbody["asset_ids"]']
      : ['\treturn common.WithSubmitRunSource(map[string]any{', '\tbody := map[string]any{'],
    ...(kind === "video" ? [["\t}, opts.Source)\n}", '\t}\n\tif strings.TrimSpace(opts.ThreadID) != "" {\n\t\tbody["thread_id"] = strings.TrimSpace(opts.ThreadID)\n\t}\n\treturn common.WithSubmitRunSource(body, opts.Source)\n}'] as [string, string]] : []),
  ]);
}
await patchFile("cmd/get_thread.go", [
  ['import (\n', 'import (\n\t"encoding/json"\n'],
  ["\tvar opts common.GetThreadOptions", "\tvar opts common.GetThreadOptions\n\tvar rawJSON bool"],
  ["\t\t\topts.Version = common.GetThreadVersionV2", '\t\t\tif !rawJSON { opts.Version = common.GetThreadVersionV2 }'],
  ["\t\t\tresult, err := common.GetThread(cmd.Context(), &opts, runner)", '\t\t\tresult, err := common.GetThread(cmd.Context(), &opts, runner)\n\t\t\tif rawJSON && result != nil {\n\t\t\t\tdata := json.RawMessage(result.RawData)\n\t\t\t\tif len(data) == 0 { data = json.RawMessage("null") }\n\t\t\t\treturn common.WriteJSON(stdout, map[string]any{"ret": result.Ret, "errmsg": result.Errmsg, "log_id": result.LogID, "data": data})\n\t\t\t}'],
  ['\tcmd.Flags().StringVar(&opts.ThreadID,', '\tcmd.Flags().BoolVar(&rawJSON, "json", false, "return structured thread response without triggering generation")\n\tcmd.Flags().StringVar(&opts.ThreadID,'],
]);
const goExecutable = process.env.TOONFLOW_GO_PATH || "go";
const environment = { ...process.env, GOPATH: join(projectDirectory, "build", "xyqGoPath"), GOCACHE: join(projectDirectory, "build", "xyqGoCache"), GOTOOLCHAIN: "local" };
async function run(args: string[]) {
  const child = Bun.spawn([goExecutable, ...args], { cwd: sourceDirectory, env: environment, stdio: ["ignore", "inherit", "inherit"], windowsHide: true });
  if (await child.exited !== 0) throw new Error("小云雀 CLI 编译失败");
}
await run(["fmt", "./cmd/...", "./internal/..."]);
const binaryDirectory = join(projectDirectory, "build", "xyqCli");
await mkdir(binaryDirectory, { recursive: true });
await run(["build", "-trimpath", "-ldflags", "-s -w -X github.com/Pippit-dev/pippit-cli/internal/version.Version=1.0.57-toonflow.1", "-o", join(binaryDirectory, process.platform === "win32" ? "pippit-tool-cli.exe" : "pippit-tool-cli"), "."]);
await cp(join(packageDirectory, "LICENSE"), join(binaryDirectory, "license.txt"));
await writeAtomic(join(binaryDirectory, "source.json"), JSON.stringify({ version: metadata.version, revision, patch: "toonflowThreadReuse1" }, null, 2));
console.log("已准备支持会话复用的小云雀 CLI");

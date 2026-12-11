import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { dirname, join, normalize, resolve } from "node:path";
import { freemem, totalmem } from "node:os";
import { readdir, readFile, stat } from "@toonflow/file";
import conf from "@/utils/conf";
import { engineIds, getConfig, type EngineConfig, type EngineId } from "./config";
import { engineJson, pause } from "./transport";
import { isEnabled } from "@/utils/multiTenant/mode";
import type { LocalEnginesStatus } from "@/types/localEngines";

const exec = promisify(execFile);
const transitions = new Map<EngineId, { phase: "starting" | "stopping"; pid: number; at: number }>();
const locked = new Set<EngineId>();
const waiting = new Map<string, { engineId: EngineId; label: string; at: number; phase: "queued" | "running" }>();
let slot: string | undefined;
let policyTimer: ReturnType<typeof setInterval> | undefined;
let policyRunning = false;
const idle = new Map<EngineId, { since: number; released: boolean; message: string }>();
function alive(pid: number) { try { process.kill(pid, 0); return true; } catch { return false; } }
async function releaseModels(engineId: EngineId, target: EngineConfig) {
  const latest = await probe(engineId, target);
  if (!latest.up || latest.busy || latest.message || await unsettled(engineId)) throw new Error("引擎有任务占用或队列未确认，未释放模型");
  const result = await engineJson(target.baseUrl, engineId === "comfy" ? "/free" : "/api/model/release", engineId === "comfy" ? { unload_models: true, free_memory: true } : {}, undefined, 30000);
  if (engineId === "drama3" && result.engine_loaded !== false) throw new Error("尚未确认模型释放完成");
  idle.set(engineId, { since: Date.now(), released: true, message: engineId === "comfy" ? "卸载请求已接受" : "模型已释放" });
}

export async function probe(engineId: EngineId, config: EngineConfig) {
  const base = { engineId, baseUrl: config.baseUrl, enabled: config.enabled, up: false, busy: false,
    running: 0, queued: 0, modelLoaded: undefined as boolean | undefined, gpus: [] as { name: string; total: number; free: number }[], message: "" };
  if (!config.enabled) return { ...base, message: "尚未启用" };
  try {
    if (engineId === "comfy") {
      const stats = await engineJson(config.baseUrl, "/system_stats", undefined, undefined, 3000);
      base.up = !!stats.system && Array.isArray(stats.devices);
      if (!base.up) throw new Error("该地址不是 ComfyUI 服务");
      base.gpus = stats.devices.filter((device: any) => device.type !== "cpu").map((device: any) => ({
        name: String(device.name), total: Number(device.vram_total), free: Number(device.vram_free),
      }));
      const queue = await engineJson(config.baseUrl, "/queue", undefined, undefined, 3000);
      if (!Array.isArray(queue.queue_running) || !Array.isArray(queue.queue_pending)) throw new Error("无法确认原生队列");
      base.running = queue.queue_running.length; base.queued = queue.queue_pending.length;
    } else {
      const identity = await engineJson(config.baseUrl, "/api/instance", undefined, undefined, 3000);
      if (identity.app !== "drama3-studio") throw new Error("该地址不是 Drama3 Studio");
      base.up = true;
      const [jobs, model] = await Promise.all([engineJson(config.baseUrl, "/api/jobs", undefined, undefined, 3000), engineJson(config.baseUrl, "/api/model", undefined, undefined, 3000)]);
      if (!Array.isArray(jobs.jobs)) throw new Error("无法确认原生队列");
      base.running = jobs.jobs.filter((job: any) => job.status === "running").length;
      base.queued = jobs.jobs.filter((job: any) => job.status === "queued").length;
      base.modelLoaded = model.engine_loaded;
      base.busy = model.releasing_resources === true;
    }
    base.busy ||= base.running + base.queued > 0;
  } catch (error) { base.busy = base.up; base.message = error instanceof Error ? error.message : "无法连接引擎"; }
  return base;
}

export async function unsettled(engineId: EngineId, exceptSubmissionKey?: string) {
  const root = join(dirname(conf.path), "mediaTasks");
  const workspaces = await readdir(root, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return []; throw error;
  });
  for (const workspace of workspaces.filter(item => item.isDirectory())) {
    for (const file of await readdir(join(root, workspace.name))) {
      if (!/^task[0-9a-f]+\.json$/.test(file)) continue;
      const record = JSON.parse(await readFile(join(root, workspace.name, file), "utf8"));
      if (exceptSubmissionKey && record.checkpoint?.providerData?.submissionKey === exceptSubmissionKey) continue;
      if (record.checkpoint?.providerData?.localEngineId === engineId && ["running", "interrupted"].includes(record.state)) return true;
    }
  }
  return false;
}

export async function launchInfo(engineId: EngineId, config: EngineConfig) {
  if (process.platform !== "win32" || !config.installDir) return undefined;
  const root = resolve(config.installDir);
  const port = new URL(config.baseUrl).port || "80";
  const script = join(root, engineId === "comfy" ? "ComfyUI/main.py" : "tools/windows_launcher.py");
  const candidates = engineId === "comfy" ? ["python_embeded/python.exe"] : ["runtime/python/python.exe", ".venv/Scripts/python.exe"];
  for (const candidate of candidates) {
    const executable = join(root, candidate);
    if (!await stat(executable).then(item => item.isFile(), () => false) || !await stat(script).then(item => item.isFile(), () => false)) continue;
    return { executable, script, root, args: engineId === "comfy"
      ? ["-s", script, "--windows-standalone-build", "--listen", "127.0.0.1", "--port", port]
      : ["-I", script, "ui", "--no-browser", "--host", "127.0.0.1", "--port", port] };
  }
  return undefined;
}

export async function status(): Promise<LocalEnginesStatus> {
  const saved = await getConfig();
  const engines = await Promise.all(engineIds.map(async engineId => {
    const result = await probe(engineId, saved.config[engineId]);
    const transition = transitions.get(engineId);
    if (transition && (Date.now() - transition.at > 120000 || !alive(transition.pid) || (transition.phase === "starting" && result.up))) transitions.delete(engineId);
    const phase = transitions.get(engineId)?.phase ?? (!result.enabled ? "disabled" : !result.up ? "offline" : result.busy ? "busy" : "online");
    return { ...result, phase, canManage: !!await launchInfo(engineId, saved.config[engineId]),
      pending: [...waiting.values()].filter(item => item.engineId === engineId).length,
      resourcePolicy: idle.get(engineId) };
  }));
  return { ...saved, engines, queue: [...waiting.entries()].map(([id, value]) => ({ id, ...value })), memory: { total: totalmem(), free: freemem() } };
}

export async function operate(engineId: EngineId, action: "start" | "stop" | "release") {
  if (locked.has(engineId) || slot) throw new Error("引擎正在处理任务，请稍后再试");
  locked.add(engineId);
  try {
    const { config } = await getConfig();
    const target = config[engineId];
    if (!target.enabled) throw new Error("请先启用该引擎");
    const current = await probe(engineId, target);
    if (action === "start" && current.up) return;
    if (action !== "start" && (!current.up || current.busy || current.message || [...waiting.values()].some(item => item.engineId === engineId) || await unsettled(engineId))) throw new Error("引擎离线、有任务占用或队列状态未确认，未执行操作");
    if (action === "release") {
      await releaseModels(engineId, target);
      return;
    }
    const launch = await launchInfo(engineId, target);
    if (!launch) throw new Error("请配置该引擎的独立安装目录");
    if (action === "start") {
      const literal = (value: string) => `'${value.replaceAll("'", "''")}'`;
      const port = Number(new URL(target.baseUrl).port || 80);
      const script = String.raw`$engines = Get-CimInstance Win32_Process | Where-Object {
        $_.ExecutablePath -eq ${literal(launch.executable)} -and $_.CommandLine.Replace('/', '\').ToLowerInvariant().Contains(${literal(normalize(launch.script).toLowerCase())})
      }; foreach ($engine in $engines) {
        $match = [regex]::Match($engine.CommandLine, '--port(?:=|\s+)(\d+)');
        $enginePort = if ($match.Success) { [int]$match.Groups[1].Value } else { ${engineId === "comfy" ? 8188 : 8879} };
        if ($enginePort -eq ${port}) { $engine.ProcessId; break }
      }`;
      const { stdout } = await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], { windowsHide: true });
      if (stdout.trim()) throw new Error(`引擎进程 ${stdout.trim()} 仍在运行，但服务未就绪；请先核对原任务与引擎日志，未重复启动`);
      const child = spawn(launch.executable, launch.args, { cwd: launch.root, detached: true, stdio: "ignore", windowsHide: true, env: { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" } });
      await new Promise<void>((resolve, reject) => { child.once("spawn", resolve); child.once("error", reject); });
      child.unref();
      if (!child.pid) throw new Error("引擎未返回进程标识");
      transitions.set(engineId, { phase: "starting", pid: child.pid, at: Date.now() });
    } else {
      const port = Number(new URL(target.baseUrl).port || 80);
      const script = `$p = Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1; if ($p) { Get-CimInstance Win32_Process -Filter (\"ProcessId = \" + $p.OwningProcess) | Select-Object ProcessId,ExecutablePath,CommandLine | ConvertTo-Json -Compress }`;
      const { stdout } = await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], { windowsHide: true });
      const processInfo = JSON.parse(stdout);
      if (normalize(processInfo.ExecutablePath ?? "").toLowerCase() !== normalize(launch.executable).toLowerCase()
        || !String(processInfo.CommandLine).replaceAll("/", "\\").toLowerCase().includes(normalize(launch.script).toLowerCase())) throw new Error("无法核实引擎进程，未关闭服务");
      const latest = await probe(engineId, target);
      if (!latest.up || latest.busy || latest.message || await unsettled(engineId)) throw new Error("队列状态已变化，未关闭服务");
      await exec("taskkill.exe", ["/PID", String(processInfo.ProcessId), "/T", "/F"], { windowsHide: true });
      transitions.set(engineId, { phase: "stopping", pid: processInfo.ProcessId, at: Date.now() });
    }
  } finally { locked.delete(engineId); }
}

export async function acquireSlot(id: string, engineId: EngineId, label: string, signal?: AbortSignal) {
  if (waiting.has(id)) throw new Error("该本地任务已在运行，请勿重复提交");
  waiting.set(id, { engineId, label, at: Date.now(), phase: "queued" });
  try {
    while (true) {
      signal?.throwIfAborted();
      if (!slot && !locked.size && waiting.keys().next().value === id) {
        slot = id;
        const { config } = await getConfig();
        const probes = await Promise.all(engineIds.filter(key => config[key].enabled).map(key => probe(key, config[key])));
        const own = probes.find(item => item.engineId === engineId);
        if (!own?.up) throw new Error("目标本地引擎离线，请先启动服务");
        const protectedTasks = await Promise.all(engineIds.map(key => unsettled(key, id)));
        if (!protectedTasks.some(Boolean) && !probes.some(item => item.up && (item.busy || item.message))) {
          for (const other of probes.filter(item => item.engineId !== engineId && item.up)) {
            if (other.modelLoaded === false) continue;
            await releaseModels(other.engineId, config[other.engineId]);
          }
          waiting.get(id)!.phase = "running";
          idle.delete(engineId);
          return () => { waiting.delete(id); if (slot === id) slot = undefined; };
        }
        slot = undefined;
      }
      await pause(2000, signal);
    }
  } catch (error) { waiting.delete(id); if (slot === id) slot = undefined; throw error; }
}

export function startResourcePolicy() {
  if (policyTimer) return;
  policyTimer = setInterval(async () => {
    if (policyRunning || slot || locked.size || isEnabled()) return;
    policyRunning = true;
    try {
      const { config } = await getConfig();
      if (!config.autoRelease) { idle.clear(); return; }
      for (const engineId of engineIds.filter(id => config[id].enabled)) {
        const native = await probe(engineId, config[engineId]);
        if (!native.up || native.busy || native.message || [...waiting.values()].some(item => item.engineId === engineId) || await unsettled(engineId)) { idle.delete(engineId); continue; }
        const state = idle.get(engineId) ?? { since: Date.now(), released: false, message: "" };
        idle.set(engineId, state);
        if (!state.released && Date.now() - state.since >= 60000) {
          try { await operate(engineId, "release"); }
          catch (error) { state.message = error instanceof Error ? error.message : "模型释放失败"; }
        }
      }
    } catch { /* 下次调度重新核对引擎状态。 */ }
    finally { policyRunning = false; }
  }, 5000);
  policyTimer.unref();
}

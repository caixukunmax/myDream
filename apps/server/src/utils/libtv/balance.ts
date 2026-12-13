import { createHash } from "node:crypto";
import { z } from "zod";
import conf from "@/utils/conf";
import { consumptionPatch, creditAmount, recordBalanceEstimate } from "@/utils/media/consumption";

export interface AccountWindow {
  open(): void;
  authorize(entry: string): () => void;
  read(signal: AbortSignal): Promise<unknown>;
}
const accountSchema = z.strictObject({
  name: z.string().trim().min(1).max(128), plan: z.string().trim().min(1).max(64), personal: z.boolean(),
  total: creditAmount, subscription: creditAmount, prepaid: creditAmount, card: creditAmount, free: creditAmount,
}).refine(a => Math.abs(a.total - a.subscription - a.prepaid - a.card - a.free) < 0.00001);
type Account = z.infer<typeof accountSchema>;
let reader: AccountWindow | undefined;
let latest: (Account & { updatedAt: number }) | undefined;
let revision = 0;
let reading = false;
let notice = "";
const running = new Set<{ overlap: boolean }>();

export function useAccountWindow(value: AccountWindow) { reader = value; }
export function authorizationWindow() { return reader?.authorize; }
function scopeOf(account: Account) {
  return createHash("sha256").update(JSON.stringify([account.name, account.plan, account.personal])).digest("hex");
}
export function balanceScope() { return reader ? conf.get("libtvBalanceLink", "") : ""; }

const readFailures = new Map([
  ["page", "LibTV 账户页加载超时，请稍后刷新。"],
  ["signedOut", "请在账户网页确认登录后返回。"],
  ["avatar", "LibTV 首页未显示账号头像，请检查账户网页。"],
  ["panel", "LibTV 头像已加载，但积分面板没有展开。"],
  ["loading", "LibTV 账号面板已展开，积分仍未加载。"],
  ["name", "无法从 LibTV 积分面板确认账号昵称。"],
  ["details", "LibTV 积分明细不完整，请稍后刷新。"],
  ["sum", "LibTV 积分总额与分类合计不一致，本次未更新。"],
  ["stable", "LibTV 积分仍在变化，请稍后刷新。"],
]);

async function sample(signal?: AbortSignal, failed?: (message: string) => void) {
  if (!reader || reading || signal?.aborted) return;
  const version = revision;
  reading = true;
  try {
    const timeout = AbortSignal.timeout(12500);
    const result = accountSchema.safeParse(await reader.read(signal ? AbortSignal.any([signal, timeout]) : timeout));
    if (version !== revision || signal?.aborted || !result.success) return;
    return { ...result.data, updatedAt: Date.now() };
  } catch (error) {
    const stage = error instanceof Error && "stage" in error && typeof error.stage === "string" ? error.stage : "";
    failed?.(readFailures.get(stage) ?? "暂时无法读取 LibTV 余额，请稍后刷新。");
    return;
  } finally { reading = false; }
}

export function balanceStatus() {
  return { available: !!reader, linked: !!balanceScope(), account: latest, notice, reading };
}

export function disconnectBalance() {
  if (!reader) return;
  revision++;
  if (balanceScope()) conf.delete("libtvBalanceLink");
  latest = undefined;
  notice = "";
}

export async function manageBalance(action: "open" | "refresh" | "disconnect", verify?: () => Promise<Identity | undefined>) {
  if (!reader) throw new Error("请在 myDream 桌面版连接 LibTV 网页");
  if (action === "disconnect") {
    disconnectBalance();
  } else if (action === "open") {
    reader.open();
  } else {
    if (reading || running.size) throw new Error("任务或余额同步进行中，请稍后再试");
    const version = revision;
    let failure = "LibTV 返回的积分格式无法识别。";
    const [account, identity] = await Promise.all([
      sample(undefined, message => { failure = message; }),
      verify?.().catch(() => undefined),
    ]);
    if (version !== revision) return balanceStatus();
    if (!account) {
      if (verify) disconnectBalance();
      notice = failure;
    } else if (verify && (!account.personal || personalUser(identity)?.name !== account.name)) {
      disconnectBalance();
      notice = "无法确认网页与 MCP 为同一个人账号，积分同步已暂停。请核对账户后刷新。";
    } else {
      revision++;
      conf.set("libtvBalanceLink", scopeOf(account));
      latest = account;
      notice = account.personal ? "" : "未确认个人空间，仅显示余额。";
    }
  }
  return balanceStatus();
}

// MCP 与 CLI 共用一笔网页余额，复查也要使重叠的采样失效。任何查询失败都不影响原任务。
export async function trackLibTv<T>(run: (exclusive: () => boolean) => Promise<T>) {
  for (const entry of running) entry.overlap = true;
  const entry = { overlap: running.size > 0 };
  running.add(entry);
  try { return await run(() => !entry.overlap); }
  finally { running.delete(entry); }
}

type Identity = { nickname?: unknown; userUuid?: unknown; userId?: unknown; activeTeamId?: unknown };
function personalUser(identity?: Identity) {
  if (String(identity?.activeTeamId) !== "0" || typeof identity?.nickname !== "string") return;
  const id = identity.userUuid || identity.userId;
  if (!id || !identity.nickname.trim()) return;
  return { id: String(id), name: identity.nickname.trim() };
}

export function measureLibTv<T extends object>(identity: Identity | undefined, verify: () => Promise<Identity | undefined>,
  signal: AbortSignal | undefined, run: () => Promise<T>) {
  return trackLibTv(async exclusive => {
    const user = personalUser(identity);
    const version = revision;
    const scope = balanceScope();
    const isolated = () => version === revision && exclusive() && !signal?.aborted;
    if (!reader || !scope || !isolated()) return run();
    if (!user) {
      notice = "生成渠道未确认个人账号，本次跳过余额推算。";
      return run();
    }
    const matches = (account?: Account) => account?.personal && account.name === user.name && scopeOf(account) === scope;
    let failure = "生成前未读到余额，本次跳过推算。";
    const before = await sample(signal, message => { failure = message; });
    if (!isolated()) return run();
    if (!before || !matches(before)) {
      notice = before ? "套餐、空间或账号与已连接账户不符，请核对后刷新。" : failure;
      return run();
    }
    latest = before;
    notice = "";
    const assets = await run();
    if (!isolated()) return assets;
    if (consumptionPatch(assets).consumption) {
      const after = await sample(signal);
      if (isolated()) {
        if (after && matches(after)) latest = after;
        else notice = "已记录渠道扣费，未能刷新同一账户的余额。";
      }
      return assets;
    }
    const [current, after] = await Promise.all([verify().catch(() => undefined), sample(signal)]);
    if (!isolated()) return assets;
    const same = personalUser(current);
    if (!after || !matches(after) || same?.id !== user.id || same.name !== user.name) {
      notice = "未能确认同一账户的生成后余额，已跳过推算。";
      return assets;
    }
    latest = after;
    const delta = Number((before.total - after.total).toFixed(6));
    if (delta > 0 && (["subscription", "prepaid", "card", "free"] as const).every(key => after[key] <= before[key])) {
      recordBalanceEstimate(assets, delta, scope);
    } else {
      notice = delta === 0 ? "余额没有变化，可能尚未结算，本次未记录消耗。" : "检测到积分增加或分类变化，本次跳过推算。";
    }
    return assets;
  });
}

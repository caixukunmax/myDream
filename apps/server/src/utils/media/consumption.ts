import { z } from "zod";

export const creditAmount = z.number().finite().min(0).max(1_000_000_000);
export const consumptionSchema = z.strictObject({ credits: creditAmount, source: z.enum(["provider", "manual", "balance"]), scope: z.string().regex(/^[a-f0-9]{64}$/).optional() });
export type Consumption = z.infer<typeof consumptionSchema>;

// 一次请求可能产出多个文件。费用随整批结果传递，不写进媒体文件或供应商复查凭据。
const receipts = new WeakMap<object, Consumption>();
export function withConsumption<T extends object>(assets: T, ...records: unknown[]): T {
  const amounts = new Set<number>();
  for (const record of records) {
    if (!record || typeof record !== "object") continue;
    const item = record as Record<string, unknown>;
    for (const source of [item, item.billing, item.usage]) {
      if (!source || typeof source !== "object") continue;
      // 只认已扣积分，不猜测 price、cost、余额差或 token 数的单位。
      for (const key of ["credits_used", "creditsUsed", "consumed_credits", "consumedCredits", "credits_consumed", "creditsConsumed", "charged_credits", "chargedCredits", "credits_charged", "creditsCharged", "points_consumed", "pointsConsumed", "consumed_points", "consumedPoints"]) {
        const raw = (source as Record<string, unknown>)[key];
        if (raw == null) continue;
        const parsed = creditAmount.safeParse(typeof raw === "string" && /^\d+(?:\.\d+)?$/.test(raw) ? Number(raw) : raw);
        if (parsed.success) amounts.add(parsed.data);
      }
    }
  }
  if (amounts.size === 1) receipts.set(assets, { credits: [...amounts][0]!, source: "provider" });
  return assets;
}

export function recordBalanceEstimate(assets: object, delta: number, scope?: string) {
  const parsed = creditAmount.safeParse(delta);
  if (!receipts.has(assets) && parsed.success && parsed.data > 0) receipts.set(assets, { credits: parsed.data, source: "balance", scope });
}

export function consumptionPatch(assets: object) {
  const consumption = receipts.get(assets);
  return consumption ? { consumption } : {};
}

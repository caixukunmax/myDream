// https://api.wxksai.com/docs/ 和 /seedance-2-5.html，2026-12-15 公开价。
// /v1/models 没有完整价表。公开价只用于本地展示，不参与结算、生成确认或扣费拦截。
type ReferenceBilling = "roundTotal" | "ceilEach" | "actual";
type Rate = {
  unit: "张" | "条" | "秒" | "次";
  tiers: [string, string][];
  note?: string;
  byDuration?: boolean;
  references?: ReferenceBilling;
};
type Prices = string | Record<string, string>;

function rate(unit: Rate["unit"], prices: Prices, note?: string): Rate {
  return { unit, tiers: typeof prices === "string" ? [["", prices]] : Object.entries(prices), note };
}
const image = (prices: Prices) => rate("张", prices);
const video = (prices: Prices, note?: string) => rate("条", prices, note);
const second = (prices: Prices, note?: string, references?: ReferenceBilling) => ({ ...rate("秒", prices, note), references });

const rates = new Map<string, Rate>(Object.entries({
  "tt-image-2.5": image("0.0975"),
  "tt-image-2": image("0.0715"),
  "banana-2": image("0.234"),
  "banana-pro": image("0.325"),
  "gpt-image-2-line1": image({ "1K": "0.13", "2K": "0.195", "4K": "0.26" }),
  "gpt-image-2-line2": image("0.13"),
  "gpt-image-2.5-flare": image({ "1K": "0.13", "2K": "0.156", "4K": "0.195" }),
  "gpt-image-2.5-sunburst": image({ "1K": "0.26", "2K": "0.325", "4K": "0.39" }),
  "nano-banana-2-lite": image("0.104"),
  "nano-banana-2": image("0.13"),
  "nano-banana-pro": image("0.39"),

  "nx-seedance-2.5": video("3.50"),
  "sd-2.5-满血": second({ "480P": "0.30", "720P": "0.45", "1080P": "1.80" }),
  "hm-sd-2.5-30-10-10-deal-x": second({ "720P": "0.52", "1080P": "1.90", "4K": "5.00" }),
  "seedance-2.5-bd-2": video("5.90", "720P"),
  "超特快稳定渠道": video("5.20"),
  "seedance-2.5-flash": video("2.50", "限量活动价，售完即止"),
  "hm-video-sd-2.5-deal-n": video({ "480P": "3.90", "720P": "4.90" }),
  "sd-2.5-face": second({ "480P": "0.30", "720P": "0.45" }, "输出与参考视频时长相加计费", "roundTotal"),
  "宽审核渠道": video("4.90"),
  "sd25-v": video("9.09", "固定 30 秒 · 720P"),
  "sd25-qp30": { ...video({ "10 秒": "7.787", "15 秒": "11.687", "30 秒": "23.387" }), byDuration: true },
  "sd25-gf1080": second("1.29"),
  "YB-Seedance-2.5-720P": second("0.78"),
  "seedance-2.5-full-720p-9img": video("2.52"),
  "seedance-2.0-fast-通用": video("2.30"),
  "seedance-2.0-mini-720p": video("1.40"),
  "sd20-ref1007": video("4.75"),
  "seedance-2.0-fast-480p-900": video("2.10"),
  "seedance-2.0-fast-720p-900": video("2.10"),
  "seedance-2.0-full-480p-933": video("2.10"),
  "seedance-2.0-full-720p-900": video("2.10"),
  "seedance-2.0-full-720p-933": video("3.92"),
  "seedance-2.0-fast-720p-900-15s": video("2.52"),
  "kp-seedance2.0": video({ "480P": "3.00", "720P": "3.50" }),
  "wan3.0-prime": second("0.38"),
  "wan3.0-video": second("0.25"),
  "kp-wan3.0": video("4.50"),
  "kp-wan3.0-pro": video({ "480P": "4.00", "720P": "4.50", "1080P": "5.50" }),
  "minimax-h3-1-15s": second({ "480P": "0.084", "768P": "0.098", "1080P": "0.28" }),
  "minimax-h3-4-30s": second({ "480P": "0.07", "720P": "0.084", "768P": "0.084", "1080P": "0.28" }),
  "happy-horse-2.0": video("3.50"),
  "随时挂": video("2.00"),
  "model-1796805438036971": rate("次", { "480P": "3.90", "720P": "6.30" }),
  "model-388373234946412546": second({ "480P": "0.12", "720P": "0.21", "1080P": "0.45" }, "参考视频按相同单价另计", "actual"),
  "hm-video-happywan-gz": second({ "480P": "0.12", "720P": "0.24", "1080P": "0.54" }, "每段参考视频向上取整到秒，按同价另计", "ceilEach"),
  "wxks-video-45s": second({ "480P": "0.30", "1080P": "0.70" }),
}));

export function wxksaiRate(modelId: string) {
  return rates.get(modelId);
}

type EstimateInput = {
  providerId: string;
  modelId: string;
  size?: string;
  resolution?: string;
  duration?: number;
  videos?: readonly unknown[];
  videoDurations?: readonly number[];
};

// 以万分之一元汇总，保留图片和时长分档的 3–4 位小数。
function yuan(amount: number) {
  return "¥" + (amount / 10000).toFixed(4).replace(/(\.\d{2})00$/, "$1").replace(/(\.\d{3})0$/, "$1");
}

function estimateItem(input: EstimateInput, rate: Rate) {
  const { duration, videos, videoDurations } = input;
  const image = rate.unit === "张";
  if (!image && (!duration || !Number.isInteger(duration) || duration < 1)) return;
  const size = (image ? input.size : input.resolution)?.trim().toUpperCase();
  const tier = rate.byDuration ? `${duration} 秒` : size;
  const unitPrice = rate.tiers.find(([name]) => !name || name === tier)?.[1];
  if (!unitPrice) return;
  const spec = [size, !image && `${duration} 秒`].filter(Boolean).join(" · ");
  let quantity = rate.unit === "秒" ? duration! : 1;
  let multiplier = `${quantity} ${rate.unit}`;
  if (rate.references && videos?.length) {
    if (!videoDurations || videoDurations.length !== videos.length || videoDurations.some(value => !Number.isFinite(value) || value <= 0)) {
      return { pending: true } as const;
    }
    const sum = videoDurations.reduce((total, value) => total + (rate.references === "ceilEach" ? Math.ceil(value) : value), 0);
    const seconds = rate.references === "roundTotal" ? Math.round(sum) : Number(sum.toFixed(3));
    quantity += seconds;
    multiplier = `（输出 ${duration} 秒 + 参考 ${seconds} 秒）`;
  }
  const amount = Math.round(Math.round(Number(unitPrice) * 10000) * quantity);
  return { amount, detail: `${spec}\n¥${unitPrice}/${rate.unit} × ${multiplier} = ${yuan(amount)}` };
}

export function wxksaiEstimate(inputs: readonly EstimateInput[]) {
  const first = inputs[0];
  if (!first || inputs.some(input => input.providerId !== "wxksai" || input.modelId !== first.modelId)) return;
  const rate = wxksaiRate(first.modelId);
  if (!rate) return { price: "暂无公开价", tips: "请在无限扩散模型广场查看当前账号报价。" };
  let total = 0;
  const details: string[] = [];
  for (const [index, input] of inputs.entries()) {
    const item = estimateItem(input, rate);
    if (!item) return { price: "暂无估算", tips: "当前规格没有对应的公开价格，请检查分辨率和时长。" };
    if (item.pending) return { price: "参考时长待确认", tips: "此模型还要计入参考视频费用。读取到全部参考时长后自动计算总价。" };
    total += item.amount;
    details.push((inputs.length > 1 ? `片段 ${index + 1} · ` : "") + item.detail);
  }
  if (inputs.length > 1) details.push(`共 ${inputs.length} 段，合计 ${yuan(total)}`);
  if (rate.note) details.push(rate.note);
  details.push("无限扩散公开参考价 · 2026-12-15", "实际费用以渠道账单为准");
  return { price: `预估 ${yuan(total)}`, tips: details.join("\n"), amount: total / 10000 };
}

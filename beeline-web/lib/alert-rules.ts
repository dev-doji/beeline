export const alertModes = ["below", "above", "band", "drop", "rise"] as const;
export type AlertMode = typeof alertModes[number];
export type Rule = { id: number; mint: string; symbol: string; mode: AlertMode; value: string; baseline: string; target: string; upper?: string; active: number; sell_low?: number; sell_high?: number; receive_low?: string; receive_high?: string };
export type AlertEvent = { id: number; mint: string; symbol: string; message: string; observed_at: number; sell_percent?: number; observed_price?: string | null; receive_mint?: string };

const scale = 36;
function units(value: string): bigint {
  if (!/^\d{1,20}(\.\d{1,120})?$/.test(value)) return 0n;
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole + fraction.slice(0, scale).padEnd(scale, "0"));
}
function decimal(value: bigint) {
  const raw = value.toString().padStart(scale + 1, "0");
  return (raw.slice(0, -scale) + "." + raw.slice(-scale)).replace(/\.?0+$/, "");
}
export function threshold(mode: AlertMode, input: string, baseline: string) {
  if (mode === "below" || mode === "above" || mode === "band") return units(input) > 0n ? decimal(units(input)) : null;
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(input)) return null;
  const [whole, fraction = ""] = input.split(".");
  const bps = BigInt(whole + fraction.padEnd(2, "0"));
  if (bps <= 0n || (mode === "drop" && bps >= 10_000n) || units(baseline) <= 0n) return null;
  const target = units(baseline) * (10_000n + (mode === "drop" ? -bps : bps)) / 10_000n;
  return target > 0n ? decimal(target) : null;
}
export function reached(rule: Pick<Rule, "mode" | "target">, price: string) {
  const current = units(price), target = units(rule.target);
  if (current <= 0n || target <= 0n) return null;
  return rule.mode === "above" || rule.mode === "rise" ? current >= target : current <= target;
}
export function triggerState(rule: Pick<Rule, "mode" | "target" | "upper">, price: string) {
  if (rule.mode !== "band") {
    const hit = reached(rule, price);
    return hit === null ? null : Number(hit);
  }
  const current = units(price), lower = units(rule.target), upper = units(rule.upper || "");
  if (current <= 0n || (!lower && !upper) || (lower > 0n && upper > 0n && upper <= lower)) return null;
  return lower > 0n && current <= lower ? -1 : upper > 0n && current >= upper ? 1 : 0;
}

function upsideTarget(rule: Rule, state: number) {
  return rule.mode === "band" ? state > 0 : rule.mode === "above" || rule.mode === "rise";
}

export function suggestedReceiveMint(rule: Rule, state: number) {
  return (upsideTarget(rule, state) ? rule.receive_high : rule.receive_low) || "";
}

export function suggestedSellPercent(rule: Rule, state: number) {
  return upsideTarget(rule, state) ? rule.sell_high ?? 25 : rule.sell_low ?? 100;
}

export function priceForPositionTarget(nairaTarget: string, nairaCost: string, entryPrice: string) {
  const cost = units(nairaCost);
  if (cost <= 0n) return null;
  const price = units(nairaTarget) * units(entryPrice) / cost;
  return price > 0n ? decimal(price) : null;
}

export function orderedBounds(lower: string, upper: string) {
  return units(lower) > 0n && units(upper) > units(lower);
}

function usd(value: string) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD",
    ...(Number(value) < 0.01 ? { maximumSignificantDigits: 5 } : { maximumFractionDigits: 2 }) }).format(Number(value));
}
export function alertMessage(rule: Rule, price: string, state = 1) {
  if (rule.mode === "band") {
    const high = state > 0;
    return rule.symbol + (high ? " hit your upside target of " + usd(rule.upper || "") : " hit your downside target of " + usd(rule.target)) + ". CoinGecko price: " + usd(price) + ".";
  }
  if (rule.mode === "drop" || rule.mode === "rise") {
    return rule.symbol + " " + (rule.mode === "drop" ? "fell" : "rose") + " at least " + rule.value + "% from " + usd(rule.baseline) + " to " + usd(price) + ".";
  }
  return rule.symbol + " reached " + usd(price) + " (" + (rule.mode === "above" ? "at or above " : "at or below ") + usd(rule.target) + ").";
}

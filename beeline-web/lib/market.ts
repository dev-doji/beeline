export const SOL = "So11111111111111111111111111111111111111112";
export const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const exitAssets = [
  { mint: USDC, label: "USDC", decimals: 6 },
  { mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", label: "USDT", decimals: 6 },
  { mint: SOL, label: "SOL", decimals: 9 },
  { mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", label: "JUP", decimals: 6 },
] as const;

export function referenceProceeds(quantity: bigint, inputDecimals: number, inputUsd: string, outputDecimals: number, outputUsd: string) {
  const price = (value: string) => {
    const [whole, fraction = ""] = value.split(".");
    return rawAmount(whole + (fraction ? "." + fraction.slice(0, 18) : ""), 18) ?? 0n;
  };
  const from = price(inputUsd), to = price(outputUsd);
  if (quantity <= 0n || from <= 0n || to <= 0n) return null;
  return quantity * from * 10n ** BigInt(outputDecimals) / (to * 10n ** BigInt(inputDecimals));
}

export type Holding = { id: string; mint: string; raw: string; decimals: number; label: string };
export type Market = { price: string | null; symbol: string | null; chartPool?: { address: string; name: string }; pools: { name: string; reserves: string }[]; checkedAt: string; error?: string };
export type Quote = { output: string; minimum: string | null; priceImpact: number | null; checkedAt: string };
export const isAddress = (value: string) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value);

export function rawAmount(value: string, decimals: number): bigint | null {
  if (!/^\d{1,20}(\.\d{1,18})?$/.test(value)) return null;
  const [whole, fractional = ""] = value.split(".");
  if (fractional.length > decimals) return null;
  return BigInt(whole + fractional.padEnd(decimals, "0"));
}

export function displayAmount(raw: string, decimals: number) {
  if (!decimals) return raw;
  const padded = raw.padStart(decimals + 1, "0");
  const fraction = padded.slice(-decimals).replace(/0+$/, "");
  return padded.slice(0, -decimals) + (fraction ? "." + fraction : "");
}

export function atOrBelow(price: string, limit: string) {
  const decimal = /^\d{1,20}(\.\d{1,120})?$/;
  if (!decimal.test(price) || !decimal.test(limit)) return false;
  const [priceWhole, priceFraction = ""] = price.split(".");
  const [limitWhole, limitFraction = ""] = limit.split(".");
  const scale = Math.max(priceFraction.length, limitFraction.length);
  const current = BigInt(priceWhole + priceFraction.padEnd(scale, "0"));
  const threshold = BigInt(limitWhole + limitFraction.padEnd(scale, "0"));
  return current > 0n && threshold > 0n && current <= threshold;
}

export type Candle = { time: number; open: number; high: number; low: number; close: number };
export const chartRanges = {
  "1H": { timeframe: "minute", aggregate: 1, limit: 62, seconds: 3600, step: 60 },
  "2H": { timeframe: "minute", aggregate: 5, limit: 26, seconds: 7200, step: 300 },
  "1D": { timeframe: "minute", aggregate: 15, limit: 98, seconds: 86400, step: 900 },
  "1W": { timeframe: "hour", aggregate: 4, limit: 44, seconds: 604800, step: 14400 },
  "1M": { timeframe: "hour", aggregate: 12, limit: 62, seconds: 2592000, step: 43200 },
  "1Y": { timeframe: "day", aggregate: 1, limit: 184, seconds: 31536000, step: 86400 },
} as const;
export type ChartRange = keyof typeof chartRanges;
export function formatUsd(value: number | string) {
  return new Intl.NumberFormat(undefined, { style: "currency", currency: "USD",
    ...(Number(value) < 0.01 ? { maximumSignificantDigits: 4 } : { maximumFractionDigits: 2 }) }).format(Number(value));
}

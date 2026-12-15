import { coinGecko } from "@/lib/coingecko";
import { chartRanges, isAddress, type Candle, type ChartRange } from "@/lib/market";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const mint = params.get("mint") || "";
  const pool = params.get("pool") || "";
  const range = params.get("range") || "";
  if (!isAddress(mint) || !isAddress(pool) || !Object.hasOwn(chartRanges, range)) {
    return Response.json({ error: "Invalid chart request." }, { status: 400 });
  }
  const config = chartRanges[range as ChartRange];
  const cutoff = Math.floor(Date.now() / 1000) - config.seconds;
  const candles = new Map<number, Candle>();
  let before: number | undefined;

  try {
    for (let page = 0; page < (range === "1Y" ? 3 : 1); page++) {
      const query = new URLSearchParams({ token: mint, currency: "usd", aggregate: String(config.aggregate), limit: String(config.limit) });
      if (before !== undefined) query.set("before_timestamp", String(before));
      const response = await coinGecko("pools/" + pool + "/ohlcv/" + config.timeframe + "?" + query, 60);
      if (!response) return Response.json({ error: "CoinGecko is not configured." }, { status: 503 });
      if (!response.ok) {
        if (candles.size) break;
        const error = response.status === 429 ? "CoinGecko is busy. Try again shortly." : "Price history is unavailable for this pool and range.";
        return Response.json({ error }, { status: response.status === 429 ? 429 : 502 });
      }
      const data = await response.json();
      const rows: unknown = data.data?.attributes?.ohlcv_list;
      if (!Array.isArray(rows)) throw new Error("Invalid chart data");
      let oldest = Infinity;
      let added = 0;
      for (const row of rows) {
        if (!Array.isArray(row) || row.length < 5) continue;
        const [time, open, high, low, close] = row;
        if (!Number.isSafeInteger(time) || time <= 0 ||
            ![open, high, low, close].every(value => typeof value === "number" && Number.isFinite(value) && value > 0) ||
            high < Math.max(open, close) || low > Math.min(open, close)) continue;
        oldest = Math.min(oldest, time);
        if (time >= cutoff && !candles.has(time)) { candles.set(time, { time, open, high, low, close }); added++; }
      }
      if (!added || !Number.isFinite(oldest) || oldest <= cutoff || (before !== undefined && oldest >= before)) break;
      before = oldest - 1;
    }
    const series = [...candles.values()].sort((a, b) => a.time - b.time);
    const partial = !!series.length && series[0].time - cutoff > config.step * 2;
    return Response.json({ candles: series, partial });
  } catch {
    return Response.json({ error: "CoinGecko price history could not be loaded." }, { status: 502 });
  }
}

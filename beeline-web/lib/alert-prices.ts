type Price = { price: string; symbol: string };

export async function marketBatch(mints: string[]) {
  const key = process.env.COINGECKO_API_KEY;
  if (!key) throw new Error("CoinGecko key required");
  const pro = process.env.COINGECKO_PLAN === "pro";
  const limit = pro ? 30 : 10;
  const prices = new Map<string, Price>();
  for (let index = 0; index < mints.length; index += limit) {
    const batch = new Set(mints.slice(index, index + limit));
    const response = await fetch("https://" + (pro ? "pro-api" : "api") + ".coingecko.com/api/v3/onchain/networks/solana/tokens/multi/" + [...batch].join(","), {
      headers: { [pro ? "x-cg-pro-api-key" : "x-cg-demo-api-key"]: key },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (!response.ok) {
      if (response.status === 429 || mints.length <= limit) throw new Error("CoinGecko price request failed: " + response.status);
      continue;
    }
    const fetchedAt = Date.parse(response.headers.get("date") || "");
    const cacheAge = Number(response.headers.get("age") || 0);
    const freshResponse = Number.isFinite(fetchedAt) && Date.now() - fetchedAt <= 120_000 && cacheAge <= 120;
    const body = await response.json();
    for (const item of body.data ?? []) {
      const attrs = item.attributes;
      if (!attrs || !batch.has(attrs.address) || typeof attrs.price_usd !== "string" ||
          !/^\d{1,20}(\.\d{1,120})?$/.test(attrs.price_usd) || !(Number(attrs.price_usd) > 0)) continue;
      const lastTrade = Number(attrs.last_trade_timestamp);
      if (Number.isFinite(lastTrade) && lastTrade > 0) {
        if (Math.floor(Date.now() / 1000) - lastTrade > 900 || cacheAge > 120) continue;
      } else if (!freshResponse || !(Number(attrs.volume_usd?.h24) > 0)) continue;
      prices.set(attrs.address, { price: attrs.price_usd, symbol: typeof attrs.symbol === "string" ? attrs.symbol.slice(0, 24) : attrs.address.slice(0, 8) });
    }
  }
  return prices;
}

import { isAddress, SOL, USDC, type Market } from "@/lib/market";
import { coinGecko } from "@/lib/coingecko";

export async function GET(request: Request) {
  const mint = new URL(request.url).searchParams.get("mint") || "";
  if (!isAddress(mint)) return Response.json({ error: "Invalid mint." }, { status: 400 });
  try {
    const response = await coinGecko("tokens/" + mint + "/pools?include=base_token,quote_token");
    if (!response) return Response.json({ error: "CoinGecko is not configured." }, { status: 503 });
    if (response.status === 404) return Response.json({ error: "CoinGecko has no data for this mint." }, { status: 404 });
    if (response.status === 429) return Response.json({ error: "CoinGecko rate limit reached. Waiting for the next check." }, { status: 429 });
    if (!response.ok) throw new Error("Market lookup failed");
    const body = await response.json();
    const market: Market = { price: null, symbol: null, pools: [], checkedAt: response.headers.get("date") || new Date().toISOString() };
    const id = "solana_" + mint;
    const token = body.included?.find((entry: { id: string }) => entry.id === id);
    market.symbol = typeof token?.attributes?.symbol === "string" ? token.attributes.symbol.slice(0, 24) : null;
    const pools: {
      attributes?: { volume_usd?: { h24?: string }; [key: string]: unknown };
      relationships?: { base_token?: { data?: { id?: string } }; quote_token?: { data?: { id?: string } } };
    }[] = Array.isArray(body.data) ? body.data : [];
    function isSolUsdcPool(pool: (typeof pools)[number]) {
      const base = pool.relationships?.base_token?.data?.id;
      const quote = pool.relationships?.quote_token?.data?.id;
      return mint === SOL && [base, quote].includes("solana_" + USDC);
    }
    pools.sort((a, b) => Number(isSolUsdcPool(b)) - Number(isSolUsdcPool(a)) ||
      (Number(b.attributes?.volume_usd?.h24) || 0) - (Number(a.attributes?.volume_usd?.h24) || 0));
    for (const pool of pools.slice(0, 3)) {
      const side = pool.relationships?.base_token?.data?.id === id ? "base" :
        pool.relationships?.quote_token?.data?.id === id ? "quote" : null;
      const attrs = pool.attributes;
      if (!side || !attrs) continue;
      if (!market.chartPool && typeof attrs.address === "string" && isAddress(attrs.address) && typeof attrs.name === "string") {
        market.chartPool = { address: attrs.address, name: attrs.name };
      }
      const price = attrs[side + "_token_price_usd"];
      if (!market.price && typeof price === "string" && /^\d+(\.\d+)?$/.test(price)) market.price = price;
      if (typeof attrs.name === "string" && typeof attrs.reserve_in_usd === "string" && /^\d+(\.\d+)?$/.test(attrs.reserve_in_usd)) {
        market.pools.push({ name: attrs.name, reserves: attrs.reserve_in_usd });
      }
    }
    return Response.json(market);
  } catch {
    return Response.json({ error: "CoinGecko market data is unavailable." }, { status: 502 });
  }
}

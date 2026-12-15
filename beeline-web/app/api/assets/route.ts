import { coinGecko } from "@/lib/coingecko";
import { isAddress } from "@/lib/market";

export async function GET(request: Request) {
  const values = (new URL(request.url).searchParams.get("mints") || "").split(",");
  if (values.length > 30 || values.some(value => !isAddress(value))) {
    return Response.json({ error: "Invalid Solana mint list." }, { status: 400 });
  }
  const mints = new Set(values);
  try {
    const response = await coinGecko("tokens/multi/" + [...mints].join(","), 60);
    if (!response?.ok) return Response.json({});
    const result = await response.json();
    const assets: Record<string, { symbol: string; price: string | null }> = {};
    for (const item of result.data ?? []) {
      const attrs = item.attributes;
      if (!attrs || !mints.has(attrs.address) || typeof attrs.symbol !== "string") continue;
      const price = typeof attrs.price_usd === "string" && /^\d+(\.\d+)?$/.test(attrs.price_usd) ? attrs.price_usd : null;
      assets[attrs.address] = { symbol: attrs.symbol.slice(0, 24), price };
    }
    return Response.json(assets);
  } catch {
    return Response.json({});
  }
}

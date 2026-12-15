import { coinGeckoApi } from "@/lib/coingecko";

export async function GET() {
  const unavailable = () => Response.json({ error: "Naira prices are unavailable." }, { status: 502 });
  try {
    const response = await coinGeckoApi("simple/price?ids=solana,usd-coin&vs_currencies=ngn", 60);
    if (!response?.ok) return unavailable();
    const data = await response.json();
    const price = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
    return Response.json({ SOL: price(data.solana?.ngn), USDC: price(data["usd-coin"]?.ngn) });
  } catch {
    return unavailable();
  }
}

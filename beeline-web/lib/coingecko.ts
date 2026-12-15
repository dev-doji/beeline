export function coinGecko(path: string, revalidate = 30) {
  return coinGeckoApi("onchain/networks/solana/" + path, revalidate);
}

export async function coinGeckoApi(path: string, revalidate = 30) {
  const key = process.env.COINGECKO_API_KEY;
  if (!key) return null;
  const pro = process.env.COINGECKO_PLAN === "pro";
  const host = pro ? "pro-api.coingecko.com" : "api.coingecko.com";
  return fetch("https://" + host + "/api/v3/" + path, {
    headers: { [pro ? "x-cg-pro-api-key" : "x-cg-demo-api-key"]: key },
    signal: AbortSignal.timeout(8500),
    next: { revalidate },
  });
}

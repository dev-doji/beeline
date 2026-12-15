import { isAddress, SOL, USDC, type Holding } from "@/lib/market";

const demo = process.env.NEXT_PUBLIC_BEELINE_DEVNET === "true";

const programs = [
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
];

async function rpc(method: string, params: unknown[]) {
  const response = await fetch(demo
    ? process.env.SOLANA_DEVNET_RPC_URL || "https://api.devnet.solana.com"
    : process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(8500), cache: "no-store",
  });
  if (!response.ok) throw new Error("RPC unavailable");
  const payload = await response.json();
  if (payload.error || payload.result == null) throw new Error("RPC lookup failed");
  return payload.result.value;
}

export async function GET(request: Request) {
  const address = new URL(request.url).searchParams.get("address") || "";
  if (!isAddress(address)) return Response.json({ error: "Enter a valid Solana address." }, { status: 400 });
  try {
    const [balance, ...accounts] = await Promise.all([
      rpc("getBalance", [address, { commitment: "confirmed" }]),
      ...(!demo ? programs : []).map(programId => rpc("getTokenAccountsByOwner", [address, { programId }, { encoding: "jsonParsed", commitment: "confirmed" }])),
    ]);
    const holdings = new Map<string, Holding>();
    if (!Number.isSafeInteger(balance) || balance < 0) throw new Error("Invalid balance");
    if (balance > 0) holdings.set("native", { id: "native", mint: SOL, raw: String(balance), decimals: 9, label: "SOL" });
    for (const account of accounts.flat()) {
      const info = account.account?.data?.parsed?.info;
      const { amount, decimals } = info?.tokenAmount ?? {};
      const mint = info?.mint;
      if (info?.state !== "initialized" || typeof mint !== "string" || !isAddress(mint) ||
          typeof amount !== "string" || !/^\d{1,20}$/.test(amount) || !Number.isInteger(decimals) || decimals < 0 || decimals > 18 || BigInt(amount) === 0n) continue;
      if (decimals === 0 && amount === "1") continue;
      const previous = holdings.get(mint);
      holdings.set(mint, { id: mint, mint, raw: String(BigInt(previous?.raw ?? "0") + BigInt(amount)), decimals,
        label: mint === USDC ? "USDC" : mint === SOL ? "Wrapped SOL" : mint.slice(0, 6) + "…" + mint.slice(-4) });
    }
    return Response.json([...holdings.values()], { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Could not load Solana balances. Check the address or retry." }, { status: 502 });
  }
}

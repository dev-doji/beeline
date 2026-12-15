import { isAddress, USDC } from "@/lib/market";

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const inputMint = query.get("mint") || "";
  const amount = query.get("amount") || "";
  const outputMint = query.get("outputMint") || USDC;
  if (!isAddress(inputMint) || !isAddress(outputMint) || inputMint === outputMint || !/^[1-9]\d{0,19}$/.test(amount) || BigInt(amount) > 18446744073709551615n) {
    return Response.json({ error: "Invalid exit quote request." }, { status: 400 });
  }
  const key = process.env.JUPITER_API_KEY;
  if (!key) return Response.json({ error: "Jupiter quotes are not configured. You can still review the pair in Jupiter." }, { status: 503 });
  try {
    const params = new URLSearchParams({ inputMint, outputMint, amount });
    const response = await fetch("https://api.jup.ag/swap/v2/order?" + params, {
      headers: { "x-api-key": key }, signal: AbortSignal.timeout(8500), cache: "no-store",
    });
    if (response.status === 429) return Response.json({ error: "Jupiter rate limit reached. Retry shortly." }, { status: 429 });
    const body = await response.json();
    if ((response.ok && (body.outAmount === "0" || (Array.isArray(body.routePlan) && body.routePlan.length === 0))) ||
        ([400, 404, 422].includes(response.status) && typeof body.error === "string" && /no (?:swap |valid |available )?routes?|no quotes available|token is not tradable/i.test(body.error))) {
      return Response.json({ error: "No sell route available for this pair and amount. Try a different amount or check again later." }, { status: 422 });
    }
    if (response.status === 400 && typeof body.error === "string" && /not a valid token mint/i.test(body.error)) {
      return Response.json({ error: "No sell route available. Jupiter does not recognize one of the tokens in this pair." }, { status: 422 });
    }
    if (!response.ok || body.inputMint !== inputMint || body.outputMint !== outputMint ||
        body.inAmount !== amount || typeof body.outAmount !== "string" || !/^[1-9]\d*$/.test(body.outAmount)) throw new Error("Quote unavailable");
    const minimum = typeof body.otherAmountThreshold === "string" && /^\d{1,20}$/.test(body.otherAmountThreshold)
      && BigInt(body.otherAmountThreshold) <= BigInt(body.outAmount) ? body.otherAmountThreshold : null;
    const priceImpact = typeof body.priceImpact === "number" && Number.isFinite(body.priceImpact) ? body.priceImpact : null;
    return Response.json({ output: body.outAmount, minimum, priceImpact, checkedAt: new Date().toISOString() });
  } catch {
    return Response.json({ error: "Could not retrieve a Jupiter exit quote." }, { status: 502 });
  }
}

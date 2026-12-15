import { getTransactionDecoder } from "@solana/kit";
import { isAddress, USDC } from "@/lib/market";
import { calculateLtv, lendingVaultId, oracleFresh, readLoans, readVault } from "@/lib/lending";

const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const uint = (value: unknown): value is string => typeof value === "string" && /^\d{1,20}$/.test(value) && BigInt(value) <= 18446744073709551615n;

export async function POST(request: Request) {
  const host = request.headers.get("host"), origin = request.headers.get("origin");
  if (!host || !origin || !["http://" + host, "https://" + host].includes(origin)) return reply({ error: "Invalid request origin." }, 403);
  let data;
  try {
    const input = await request.text();
    if (input.length > 1200) return reply({ error: "Request too large." }, 413);
    data = JSON.parse(input);
    if (!data || typeof data !== "object") throw new Error();
  } catch { return reply({ error: "Invalid transaction request." }, 400); }

  if (data.action === "status") {
    if (typeof data.signature !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(data.signature)) return reply({ error: "Invalid signature." }, 400);
    try {
      const response = await fetch(process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com", {
        method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store", signal: AbortSignal.timeout(8000),
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getSignatureStatuses", params: [[data.signature], { searchTransactionHistory: true }] }),
      });
      const body = await response.json();
      if (!response.ok || body.error || !Array.isArray(body.result?.value)) throw new Error();
      const status = body.result.value[0];
      if (!status || !["confirmed", "finalized"].includes(status.confirmationStatus)) return reply({ status: "pending" });
      return reply({ status: status.err ? "failed" : "confirmed" });
    } catch { return reply({ error: "Solana confirmation is temporarily unavailable. Check the transaction link." }, 502); }
  }

  const key = process.env.JUPITER_API_KEY;
  if (!key) return reply({ error: "Jupiter Lend is not configured." }, 503);
  if (typeof data.signer !== "string" || !isAddress(data.signer) || !uint(data.amount) || BigInt(data.amount) <= 0n) {
    return reply({ error: "Connect a Solana wallet and enter a positive amount." }, 400);
  }

  const { action, signer, amount } = data;
  try {
    let endpoint: string;
    let payload: Record<string, unknown>;
    let projectedLtv: number | null = null;
    if (action === "earnDeposit" || action === "earnWithdraw") {
      endpoint = action === "earnDeposit" ? "earn/deposit" : "earn/withdraw";
      payload = { signer, amount, asset: USDC };
    } else {
      if (!["open", "add", "withdraw", "borrow", "repay"].includes(action)) return reply({ error: "Unknown lending action." }, 400);
      const opening = action === "open";
      const positionId = opening ? 0 : data.position;
      if (!opening && (!Number.isSafeInteger(positionId) || positionId <= 0)) return reply({ error: "Choose a loan position." }, 400);
      if (opening && !uint(data.borrowAmount)) return reply({ error: "Enter a valid USDC borrow amount." }, 400);
      const vault = await readVault();
      const loan = opening ? null : (await readLoans(signer, vault)).find(item => item.id === positionId);
      if (!opening && !loan) return reply({ error: "This position is unavailable for the connected wallet." }, 404);
      const value = BigInt(amount);
      const colDelta = opening || action === "add" ? value : action === "withdraw" ? -value : 0n;
      const debtDelta = opening ? BigInt(data.borrowAmount) : action === "borrow" ? value : action === "repay" ? -value : 0n;
      const collateral = BigInt(loan?.collateral || "0") + colDelta;
      const debt = BigInt(loan?.debt || "0") + debtDelta;
      if (collateral < 0n || debt < 0n) return reply({ error: "The amount exceeds the position’s current collateral or debt." }, 422);
      if (oracleFresh(vault)) projectedLtv = calculateLtv(String(collateral), String(debt), vault.oracleRate);
      if (debt > 0n && (debtDelta > 0n || colDelta < 0n) && (projectedLtv === null || projectedLtv >= vault.maximumBps)) {
        return reply({ error: projectedLtv === null ? "A fresh oracle price is required for this action." : "This action would bring the estimated LTV to or above the vault borrow limit." }, 422);
      }
      endpoint = "borrow/operate?market=main";
      payload = { vaultId: lendingVaultId, positionId, signer, colAmount: String(colDelta), debtAmount: String(debtDelta) };
    }

    const response = await fetch("https://api.jup.ag/lend/v1/" + endpoint, {
      method: "POST", headers: { "x-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(12_000), cache: "no-store",
    });
    const result = await response.json();
    if (!response.ok || typeof result.transaction !== "string" || result.transaction.length > 1800 || !/^[A-Za-z0-9+/]+={0,2}$/.test(result.transaction)) {
      return reply({ error: response.status === 429 ? "Jupiter is busy. Try shortly." :
        "Jupiter could not prepare this transaction. Check your balances and the vault’s available liquidity and limits." },
      response.status === 429 ? 429 : 422);
    }
    const raw = Buffer.from(result.transaction, "base64");
    const decoded = getTransactionDecoder().decode(raw);
    if (Object.keys(decoded.signatures)[0] !== signer) return reply({ error: "Jupiter returned a transaction for a different wallet." }, 502);
    const version = decoded.messageBytes[0] & 128 ? decoded.messageBytes[0] & 127 : "legacy";
    return reply({ transaction: result.transaction, version, projectedLtv, expires: Date.now() + 45_000 });
  } catch { return reply({ error: "Could not prepare the Jupiter Lend transaction." }, 502); }
}

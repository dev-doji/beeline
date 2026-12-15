import { getBase58Decoder, getBase58Encoder, getTransactionDecoder } from "@solana/kit";
import { createHash, randomBytes, verify } from "node:crypto";
import { alertDb, row, run } from "@/lib/alert-db";
import { isAddress } from "@/lib/market";

type Attempt = { request_id: string; taker: string; message_hash: string; expires: number; state: string; signature: string | null };
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const uint = (value: unknown): value is string => typeof value === "string" && /^[1-9]\d{0,19}$/.test(value) && BigInt(value) <= 18446744073709551615n;
const base64 = (value: unknown): value is string => typeof value === "string" && value.length <= 1800 && /^[\w+/]+={0,2}$/.test(value);
const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const signatureShape = (sig: unknown): sig is string => typeof sig === "string" && /^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(sig);

export async function POST(request: Request) {
  const host = request.headers.get("host");
  const origin = request.headers.get("origin");
  if (!host || !origin || !["http://" + host, "https://" + host].includes(origin)) return reply({ error: "Invalid request origin." }, 403);
  const key = process.env.JUPITER_API_KEY;
  if (!key) return reply({ error: "Jupiter swaps are not configured." }, 503);
  let body;
  try {
    const text = await request.text();
    if (text.length > 3500) return reply({ error: "Request too large." }, 413);
    body = JSON.parse(text);
    if (!body || typeof body !== "object") throw new Error();
  } catch { return reply({ error: "Invalid swap request." }, 400); }

  alertDb().exec(`CREATE TABLE IF NOT EXISTS swap_attempts (
    id TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, taker TEXT NOT NULL, message_hash TEXT NOT NULL,
    expires INTEGER NOT NULL, state TEXT NOT NULL, signature TEXT
  )`);
  if (body.action === "prepare") {
    const { inputMint, outputMint, amount, taker } = body;
    if (![inputMint, outputMint, taker].every(value => typeof value === "string" && isAddress(value)) || inputMint === outputMint || !uint(amount)) {
      return reply({ error: "Check the wallet, amount and token pair." }, 400);
    }

    try {
      const response = await fetch("https://api.jup.ag/swap/v2/order?" + new URLSearchParams({ inputMint, outputMint, amount, taker }), {
        headers: { "x-api-key": key }, cache: "no-store", signal: AbortSignal.timeout(10_000),
      });
      if (response.status === 429) return reply({ error: "Jupiter is busy. Try again shortly." }, 429);
      const order = await response.json();
      if (!response.ok || !base64(order.transaction) || typeof order.requestId !== "string" || order.requestId.length > 128 ||
        order.inputMint !== inputMint || order.outputMint !== outputMint || order.inAmount !== amount ||
        !uint(order.outAmount) || !uint(order.otherAmountThreshold) || BigInt(order.otherAmountThreshold) > BigInt(order.outAmount)) {
        return reply({ error: "Jupiter could not prepare this swap. Check your balance, fees and available liquidity." }, 422);
      }
      const decoded = getTransactionDecoder().decode(Buffer.from(order.transaction, "base64"));
      if (!Object.hasOwn(decoded.signatures, taker)) return reply({ error: "The prepared transaction does not match your wallet." }, 502);
      const providerExpiry = typeof order.expireAt === "string" ? Date.parse(order.expireAt) : NaN;
      const expires = Math.min(Date.now() + 45_000, Number.isFinite(providerExpiry) ? providerExpiry : Infinity);
      if (expires <= Date.now()) return reply({ error: "This quote expired. Try again." }, 409);
      const id = randomBytes(24).toString("hex");
      run("DELETE FROM swap_attempts WHERE expires<?", Date.now() - 86_400_000);
      run("INSERT INTO swap_attempts(id,request_id,taker,message_hash,expires,state) VALUES(?,?,?,?,?,'ready')",
        id, order.requestId, taker, digest(Uint8Array.from(decoded.messageBytes)), expires);
      return reply({ id, expires, transaction: order.transaction, output: order.outAmount, minimum: order.otherAmountThreshold });
    } catch {
      return reply({ error: "Could not prepare a signing quote from Jupiter." }, 502);
    }
  }

  if (body.action !== "execute" || typeof body.id !== "string" || !/^[a-f0-9]{48}$/.test(body.id) || !base64(body.signedTransaction)) {
    return reply({ error: "Invalid signed swap." }, 400);
  }
  const attempt = row<Attempt>("SELECT * FROM swap_attempts WHERE id=?", body.id);
  if (!attempt) return reply({ error: "This swap quote is no longer available." }, 404);
  if (attempt.state !== "ready") return reply({ state: attempt.state === "submitting" ? "unknown" : attempt.state, signature: attempt.signature });
  if (attempt.expires <= Date.now()) return reply({ error: "This quote expired. Get a fresh quote before signing again." }, 409);

  let signature: string | null = null;
  try {
    const signed = getTransactionDecoder().decode(Buffer.from(body.signedTransaction, "base64"));
    const message = Uint8Array.from(signed.messageBytes);
    const walletSignature = signed.signatures[attempt.taker as keyof typeof signed.signatures];
    const publicKey = Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(getBase58Encoder().encode(attempt.taker))]);
    if (digest(message) !== attempt.message_hash || !walletSignature ||
        !verify(null, message, { key: publicKey, format: "der", type: "spki" }, Uint8Array.from(walletSignature))) {
      return reply({ error: "The wallet signature does not match the prepared swap." }, 400);
    }
    const payerSignature = Object.values(signed.signatures)[0];
    if (payerSignature) signature = getBase58Decoder().decode(payerSignature);
  } catch {
    return reply({ error: "The wallet returned an invalid signed transaction." }, 400);
  }

  if (run("UPDATE swap_attempts SET state='submitting',signature=? WHERE id=? AND state='ready' AND expires>?", signature, body.id, Date.now()).changes !== 1) {
    return reply({ state: "unknown", signature });
  }
  let state = "unknown";
  let received: string | undefined;
  try {
    const response = await fetch("https://api.jup.ag/swap/v2/execute", {
      method: "POST", headers: { "x-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify({ requestId: attempt.request_id, signedTransaction: body.signedTransaction }),
      signal: AbortSignal.timeout(25_000), cache: "no-store",
    });
    const result = await response.json();
    if (signatureShape(result.signature)) signature = result.signature;
    if (response.ok && result.status === "Success" && result.code === 0 && signatureShape(result.signature)) {
      state = "confirmed";
      if (uint(result.totalOutputAmount)) received = result.totalOutputAmount;
    }
    else if (response.ok && result.status === "Failed" && [-1, -2, -3, -1001, -1002, -1003, -1004, -1005, -2001, -2002, -2003].includes(result.code)) state = "failed";
  } catch { /* The submitter may have received the transaction. Preserve an unknown outcome. */ }
  run("UPDATE swap_attempts SET state=?,signature=? WHERE id=?", state, signature, body.id);
  return reply({ state, signature, received });
}

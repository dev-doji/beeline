import { createHash, randomBytes, randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { alertDb, row, run } from "@/lib/alert-db";
import { isAddress, rawAmount, SOL, USDC } from "@/lib/market";

const cookie = "beeline_funding";
const asset = "solana:usdc";
type Direction = "onramp" | "offramp";
type QuoteRow = { direction: Direction; amount: string; expires: number; reference: string | null; state: string; created: number };
type Leg = { amount: number; currency: string; network: string };
const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const positive = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;
const text = (value: unknown, size: number) => typeof value === "string" ? value.trim().slice(0, size) : "";
const key = () => process.env.SWITCH_API_KEY || process.env.ONSWITCH_API_KEY || "";
const sessionEnabled = () => process.env.SWITCH_ENABLE_SESSIONS === "true";

function prepareDb() {
  alertDb().exec(`CREATE TABLE IF NOT EXISTS ramp_quotes (
    id TEXT PRIMARY KEY, device TEXT NOT NULL, direction TEXT NOT NULL, amount TEXT NOT NULL,
    expires INTEGER NOT NULL, reference TEXT, state TEXT NOT NULL DEFAULT 'quoted', created INTEGER NOT NULL
  )`);
}

function legs(data: { source?: Leg; destination?: Leg }, direction: Direction) {
  const fiat = direction === "onramp" ? data.source : data.destination;
  const crypto = direction === "onramp" ? data.destination : data.source;
  return fiat?.currency === "NGN" && fiat.network === "FIAT" && positive(fiat.amount) &&
    crypto?.currency === "USDC" && crypto.network === "SOLANA" && positive(crypto.amount)
    ? { fiat: fiat.amount, usdc: crypto.amount } : null;
}

async function switchRequest(endpoint: string, body?: object) {
  const response = await fetch("https://api.onswitch.xyz/" + endpoint, {
    method: body ? "POST" : "GET",
    headers: { "x-service-key": key(), Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(12_000), cache: "no-store", redirect: "error",
  });
  const value = await response.json();
  return { ok: response.ok && value.success === true && value.data, status: response.status, data: value.data };
}

async function solEstimate(usdc: number) {
  const token = process.env.JUPITER_API_KEY;
  const raw = rawAmount(String(usdc), 6);
  if (!token || raw === null || raw <= 0n) return null;
  try {
    const params = new URLSearchParams({ inputMint: USDC, outputMint: SOL, amount: String(raw) });
    const response = await fetch("https://api.jup.ag/swap/v2/order?" + params, {
      headers: { "x-api-key": token }, signal: AbortSignal.timeout(5000), cache: "no-store",
    });
    const out = await response.json();
    return response.ok && out.inputMint === USDC && out.outputMint === SOL && out.inAmount === String(raw) &&
      typeof out.outAmount === "string" && /^[1-9]\d{0,19}$/.test(out.outAmount) ? out.outAmount : null;
  } catch { return null; }
}

function validSecret(request: NextRequest) {
  const secret = request.cookies.get(cookie)?.value;
  return secret && /^[a-f0-9]{64}$/.test(secret) ? secret : null;
}

function payment(data: Record<string, any>, direction: Direction, reference: string, amount: string) {
  const amounts = legs(data, direction);
  const expectedType = direction.toUpperCase();
  if (!amounts || Number(amount) !== (direction === "onramp" ? amounts.fiat : amounts.usdc) ||
      data.reference !== reference || data.type !== expectedType || typeof data.status !== "string" ||
      !["AWAITING_DEPOSIT", "PROCESSING", "COMPLETED", "FAILED", "EXPIRED", "REFUNDED", "CANCELLED"].includes(data.status)) return null;
  const state = { reference, status: data.status, ...amounts };
  if (data.status !== "AWAITING_DEPOSIT") return state;
  const deposit = data.deposit;
  if (!deposit || deposit.asset !== asset || !positive(deposit.amount)) return null;
  if (deposit.amount !== Number(amount)) return null;
  const exact = Date.parse(deposit.expires_at || "");
  const created = Date.parse(data.created_at || "");
  const expires = Number.isFinite(exact) ? exact : created + 30 * 60_000;
  if (!Number.isFinite(expires)) return null;
  if (expires <= Date.now()) return { ...state, status: "EXPIRED" };
  if (direction === "onramp") {
    if (!/^\d{10}$/.test(deposit.account_number) || !text(deposit.bank_name, 100) || !text(deposit.account_name, 100)) return null;
    return { ...state, instructions: { amount: deposit.amount, expires,
      bankName: text(deposit.bank_name, 100), accountName: text(deposit.account_name, 100), accountNumber: deposit.account_number as string } };
  }
  if (typeof deposit.address !== "string" || !isAddress(deposit.address)) return null;
  return { ...state, instructions: { amount: deposit.amount, expires, address: deposit.address as string } };
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin"), host = request.headers.get("host");
  if (!origin || !host || !["http://" + host, "https://" + host].includes(origin)) return reply({ error: "Invalid request origin." }, 403);
  if (!key()) return reply({ error: "OnSwitch is not configured." }, 503);
  let data;
  try {
    const raw = await request.text();
    if (raw.length > 2000) return reply({ error: "Request too large." }, 413);
    data = JSON.parse(raw);
    if (!data || typeof data !== "object") throw new Error();
  } catch { return reply({ error: "Invalid funding request." }, 400); }
  const prior = validSecret(request);
  const secret = prior || randomBytes(32).toString("hex");
  const device = hash(secret);
  prepareDb();

  if (data.action === "quote") {
    const direction = data.direction;
    if (direction !== "onramp" && direction !== "offramp") return reply({ error: "Choose a funding direction." }, 400);
    const value = text(data.amount, 30);
    const raw = rawAmount(value, direction === "onramp" ? 2 : 6);
    if (!raw || raw > BigInt(Number.MAX_SAFE_INTEGER) || value !== data.amount || Number(value) > 99_999_999) {
      return reply({ error: "Enter a positive amount in the correct currency precision." }, 400);
    }
    try {
      const result = await switchRequest(direction + "/quote", { amount: Number(value), country: "NG", asset, channel: "BANK", ...(direction === "offramp" ? { currency: "NGN" } : {}) });
      const amounts = result.ok && legs(result.data, direction);
      if (!amounts || Number(value) !== (direction === "onramp" ? amounts.fiat : amounts.usdc)) {
        return reply({ error: "OnSwitch did not return a quote for this amount on Solana. Check the amount or try again." }, 422);
      }
      const id = randomUUID();
      const providerExpiry = Date.parse(typeof result.data.expiry === "string" ? result.data.expiry : "");
      const expires = Math.min(Date.now() + 120_000, Number.isFinite(providerExpiry) ? providerExpiry : Infinity);
      if (expires <= Date.now()) return reply({ error: "The quote expired. Request a new quote." }, 409);
      const solLamports = direction === "onramp" ? await solEstimate(amounts.usdc) : null;
      run("DELETE FROM ramp_quotes WHERE state='quoted' AND expires<?", Date.now() - 600_000);
      run("INSERT INTO ramp_quotes(id,device,direction,amount,expires,created) VALUES(?,?,?,?,?,?)", id, device, direction, value, expires, Date.now());
      const response = reply({ id, ...amounts, expires, solLamports, canStart: sessionEnabled() });
      if (!prior) response.cookies.set(cookie, secret, { httpOnly: true, sameSite: "strict", secure: request.nextUrl.protocol === "https:", path: "/", maxAge: 31_536_000 });
      return response;
    } catch { return reply({ error: "OnSwitch quotes are temporarily unavailable." }, 502); }
  }

  if (!prior || typeof data.id !== "string" || !/^[a-f0-9-]{36}$/i.test(data.id)) return reply({ error: "Get a funding quote first." }, 400);
  const quote = row<QuoteRow>("SELECT * FROM ramp_quotes WHERE id=? AND device=?", data.id, device);
  if (!quote) return reply({ error: "No funding quote was found." }, 404);
  const { direction } = quote;

  if (data.action === "status" || (data.action === "start" && quote.reference)) {
    if (!quote.reference) return reply({ error: "This quote has no payment session." }, 409);
    try {
      const result = await switchRequest("payment/status?" + new URLSearchParams({ reference: quote.reference }));
      const response = result.ok && payment(result.data, direction, quote.reference, quote.amount);
      return response ? reply(response) : reply({ error: "The payment status could not be verified. Keep your reference and check again before paying.", reference: quote.reference }, 502);
    } catch { return reply({ error: "OnSwitch status is temporarily unavailable.", reference: quote.reference }, 502); }
  }

  if (data.action !== "start" || !sessionEnabled() || data.confirmed !== true) return reply({ error: "Confirm the transfer details before creating payment instructions." }, 403);
  if (typeof data.wallet !== "string" || !isAddress(data.wallet)) return reply({ error: "Enter a Solana wallet address." }, 400);
  const name = text(data.name, 100);
  if (name.length < 2 || name !== data.name || !/^[\p{L}][\p{L} .’'-]*$/u.test(name)) return reply({ error: "Enter the account holder’s full name." }, 400);
  const bank = text(data.bankCode, 10), account = text(data.bankAccount, 20);
  if (direction === "offramp" && (!/^\d{3,6}$/.test(bank) || !/^\d{10}$/.test(account))) {
    return reply({ error: "Enter the Nigerian bank code and 10-digit account number." }, 400);
  }

  const reference = randomUUID();
  if (!run("UPDATE ramp_quotes SET reference=?, state='starting' WHERE id=? AND device=? AND reference IS NULL AND expires>?",
    reference, data.id, device, Date.now()).changes) return reply({ error: "This quote expired or its session is being created." }, 409);
  try {
    const result = await switchRequest(direction + "/initiate", {
      amount: Number(quote.amount), asset, country: "NG", channel: "BANK", reference,
      ...(direction === "onramp"
        ? { beneficiary: { holder_type: "INDIVIDUAL", holder_name: name, wallet_address: data.wallet } }
        : { currency: "NGN", refund_address: data.wallet, beneficiary: { holder_type: "INDIVIDUAL", holder_name: name, bank_code: bank, account_number: account } }),
    });
    const response = result.ok && payment(result.data, direction, reference, quote.amount);
    if (!response) {
      run("UPDATE ramp_quotes SET state='unverified' WHERE id=?", data.id);
      return reply({ error: "OnSwitch did not return verified payment instructions. Check status before attempting another transfer.", reference }, 502);
    }
    run("UPDATE ramp_quotes SET state='started' WHERE id=?", data.id);
    return reply(response);
  } catch {
    run("UPDATE ramp_quotes SET state='unverified' WHERE id=?", data.id);
    return reply({ error: "The session outcome is unknown. Check status using this reference before attempting another transfer.", reference }, 502);
  }
}

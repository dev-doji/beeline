import { createHash, randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { isAddress } from "@/lib/market";
import { rows, row, run, transaction } from "@/lib/alert-db";
import { marketBatch } from "@/lib/alert-prices";
import { CBBTC, lendingVaultId, loanKey, readLoans, readVault, type LoanRule } from "@/lib/lending";

const cookie = "beeline_alert_device";
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const reply = (value: unknown, status = 200) => NextResponse.json(value, { status, headers: { "Cache-Control": "no-store" } });
function session(request: NextRequest) {
  const value = request.cookies.get(cookie)?.value;
  return value && /^[a-f0-9]{64}$/.test(value) ? value : null;
}

export async function GET(request: NextRequest) {
  const wallet = request.nextUrl.searchParams.get("wallet") || "";
  if (!isAddress(wallet)) return reply({ error: "Enter a Solana public address." }, 400);
  const prior = session(request);
  const secret = prior || randomBytes(32).toString("hex");
  const device = hash(secret);
  try {
    const [vault, prices] = await Promise.all([readVault(), marketBatch([CBBTC]).catch(() => null)]);
    const loans = await readLoans(wallet, vault);
    const rules = rows<LoanRule>("SELECT position,threshold,active,checked_at FROM loan_watches WHERE device=? AND wallet=?", device, wallet);
    const events = rows<{ id: number; mint: string; message: string; observed_at: number }>(
      "SELECT id,mint,message,observed_at FROM events WHERE device=? AND wallet=? AND mint LIKE ? ORDER BY id DESC LIMIT 12", device, wallet, "loan:" + lendingVaultId + ":%");
    const heartbeat = row<{ expires: number }>("SELECT expires FROM leases WHERE name='heartbeat'");
    const response = reply({ vault, loans, rules, marketPrice: prices?.get(CBBTC)?.price ?? null,
      events: events.map(event => ({ id: event.id, message: event.message, observed_at: event.observed_at, position: Number(event.mint.split(":").at(-1)) })),
      online: Boolean(heartbeat && heartbeat.expires > Date.now()) });
    if (!prior) response.cookies.set(cookie, secret, { httpOnly: true, sameSite: "strict", secure: request.nextUrl.protocol === "https:", path: "/", maxAge: 31_536_000 });
    return response;
  } catch (error) { return reply({ error: error instanceof Error ? error.message : "Jupiter Lend data is unavailable." }, 502); }
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin"), host = request.headers.get("host");
  if (!host || !origin || !["http://" + host, "https://" + host].includes(origin)) return reply({ error: "Invalid request origin." }, 403);
  const secret = session(request);
  if (!secret) return reply({ error: "Refresh Beeline and try again." }, 401);
  const device = hash(secret);
  let body;
  try {
    const text = await request.text();
    if (text.length > 1200) return reply({ error: "Request too large." }, 413);
    body = JSON.parse(text);
  } catch { return reply({ error: "Invalid loan alert request." }, 400); }
  if (!body || typeof body.wallet !== "string" || !isAddress(body.wallet) ||
     !Number.isSafeInteger(body.position) || body.position <= 0) return reply({ error: "Invalid wallet or position." }, 400);
  const { wallet, position } = body;
  if (body.action === "remove") {
    transaction(() => {
      run("DELETE FROM loan_watches WHERE device=? AND wallet=? AND position=?", device, wallet, position);
      run("DELETE FROM delivery WHERE event_id IN (SELECT id FROM events WHERE device=? AND wallet=? AND mint=?)", device, wallet, loanKey(position));
    });
    return reply({ ok: true });
  }
  if (body.action !== "save" || !Number.isInteger(body.threshold) || body.threshold <= 0) return reply({ error: "Enter a positive LTV threshold." }, 400);
  try {
    const vault = await readVault();
    if (body.threshold >= vault.liquidationBps) return reply({ error: "Choose a warning threshold below the vault liquidation threshold." }, 400);
    const loan = (await readLoans(wallet, vault)).find(item => item.id === position);
    if (!loan || BigInt(loan.debt) === 0n) return reply({ error: "An active cbBTC/USDC loan is required." }, 422);
    const saved = transaction(() => {
      const existing = row("SELECT id FROM loan_watches WHERE device=? AND wallet=? AND position=?", device, wallet, position);
      if (!existing && ((row<{ count: number }>("SELECT count(*) AS count FROM loan_watches WHERE device=?", device)?.count || 0) >= 10 ||
        (row<{ count: number }>("SELECT count(*) AS count FROM loan_watches")?.count || 0) >= 40)) return false;
      run(`INSERT INTO loan_watches(device,wallet,position,threshold) VALUES(?,?,?,?)
        ON CONFLICT(device,wallet,position) DO UPDATE SET threshold=excluded.threshold,active=0,checked_at=NULL`, device, wallet, position, body.threshold);
      return true;
    });
    return saved ? reply({ ok: true }) : reply({ error: "The loan watch limit has been reached." }, 429);
  } catch { return reply({ error: "Could not verify the current Jupiter Lend position. Try again." }, 502); }
}

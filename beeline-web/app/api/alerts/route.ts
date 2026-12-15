import { createHash, randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { exitAssets, isAddress } from "@/lib/market";
import { row, rows, run, transaction } from "@/lib/alert-db";
import { alertModes, orderedBounds, threshold, type AlertMode, type Rule, type AlertEvent } from "@/lib/alert-rules";
import { emailReady, pushReady, sendEmail, validSubscription } from "@/lib/alert-delivery";
import { marketBatch } from "@/lib/alert-prices";

const cookie = "beeline_alert_device";
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(request: NextRequest) {
  const wallet = request.nextUrl.searchParams.get("wallet") || "";
  if (!isAddress(wallet)) return reply({ error: "Invalid Solana address." }, 400);
  const saved = request.cookies.get(cookie)?.value;
  const secret = saved && /^[a-f0-9]{64}$/.test(saved) ? saved : randomBytes(32).toString("hex");
  const device = digest(secret);
  const rules = rows<Rule>("SELECT id,mint,symbol,mode,value,baseline,target,upper,active,checked_at,sell_low,sell_high,receive_low,receive_high FROM watches WHERE device=? AND wallet=? ORDER BY id", device, wallet);
  const events = rows<AlertEvent>("SELECT id,mint,symbol,message,observed_at,sell_percent,observed_price,receive_mint FROM events WHERE device=? AND wallet=? AND mint NOT LIKE 'loan:%' ORDER BY id DESC LIMIT 10", device, wallet);
  const channels = row<{ push: string | null; email: string | null }>("SELECT push,email FROM channels WHERE device=?", device);
  const monitor = row<{ expires: number }>("SELECT expires FROM leases WHERE name='heartbeat'");
  const response = reply({ rules, events, push: !!channels?.push, email: channels?.email || "", emailAvailable: emailReady(),
    pushKey: pushReady() ? process.env.VAPID_PUBLIC_KEY : "", online: !!monitor && monitor.expires > Date.now() });
  if (secret !== saved) response.cookies.set(cookie, secret, { httpOnly: true, sameSite: "strict", secure: request.nextUrl.protocol === "https:", path: "/", maxAge: 31_536_000 });
  return response;
}

export async function POST(request: NextRequest) {
  const host = request.headers.get("host");
  const origin = request.headers.get("origin");
  if (!origin || !host || !["https://" + host, "http://" + host].includes(origin)) return reply({ error: "Invalid request origin." }, 403);
  const secret = request.cookies.get(cookie)?.value;
  if (!secret || !/^[a-f0-9]{64}$/.test(secret)) return reply({ error: "Refresh Beeline and try again." }, 401);
  const device = digest(secret);
  let body;
  try {
    const text = await request.text();
    if (text.length > 6000) return reply({ error: "Request too large." }, 413);
    body = JSON.parse(text);
    if (!body || typeof body !== "object") throw new Error();
  } catch { return reply({ error: "Invalid alert request." }, 400); }

  if (body.action === "push") {
    if (!pushReady() || !validSubscription(body.subscription)) return reply({ error: "This browser cannot register push notifications on this deployment." }, 400);
    run("INSERT INTO channels(device,push) VALUES(?,?) ON CONFLICT(device) DO UPDATE SET push=excluded.push", device, JSON.stringify(body.subscription));
    return reply({ ok: true });
  }
  if (body.action === "email") {
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!emailReady() || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply({ error: "Enter a valid email address on an email-enabled deployment." }, 400);
    const token = randomBytes(32).toString("hex");
    const now = Date.now();
    const reserved = transaction(() => {
      const recent = row<{ verify_until: number }>("SELECT verify_until FROM channels WHERE device=? OR pending_email=? ORDER BY verify_until DESC LIMIT 1", device, email);
      if (recent && recent.verify_until > now + 840_000) return false;
      run("INSERT INTO channels(device,pending_email,verification,verify_until) VALUES(?,?,?,?) ON CONFLICT(device) DO UPDATE SET pending_email=excluded.pending_email,verification=excluded.verification,verify_until=excluded.verify_until",
        device, email, digest(token), now + 900_000);
      return true;
    });
    if (!reserved) return reply({ error: "Wait one minute before requesting another verification email." }, 429);
    try {
      const link = new URL("/api/alerts/confirm", process.env.BEELINE_PUBLIC_URL);
      link.searchParams.set("token", token);
      await sendEmail(email, "Confirm Beeline price alerts", "Confirm your email for Beeline price alerts:\n" + link.href, "beeline-verify-" + digest(token));
      return reply({ ok: true });
    } catch { return reply({ error: "Could not send verification email. Try again in a minute." }, 502); }
  }

  const wallet = body.wallet, mint = body.mint;
  if (typeof wallet !== "string" || typeof mint !== "string" || !isAddress(wallet) || !isAddress(mint)) return reply({ error: "Invalid wallet or Solana mint." }, 400);
  if (body.action === "remove") {
    transaction(() => {
      cancelPending(device, wallet, mint);
      run("DELETE FROM watches WHERE device=? AND wallet=? AND mint=?", device, wallet, mint);
    });
    return reply({ ok: true });
  }
  if (body.action !== "save" || !alertModes.includes(body.mode) || typeof body.value !== "string" || body.value.length > 64) {
    return reply({ error: "Choose a rule and enter a valid target." }, 400);
  }
  const mode: AlertMode = body.mode;
  const value = body.value.trim();
  const sellLow = body.sellLow ?? 100;
  const sellHigh = body.sellHigh ?? 25;
  if (![sellLow, sellHigh].every(n => Number.isInteger(n) && n >= 0 && n <= 100)) {
    return reply({ error: "Enter a whole percentage from 0 to 100." }, 400);
  }
  const receiveLow = body.receiveLow ?? "";
  const receiveHigh = body.receiveHigh ?? "";
  if (![receiveLow, receiveHigh].every(value => value === "" || (value !== mint && exitAssets.some(asset => asset.mint === value)))) {
    return reply({ error: "Choose a supported output token different from the holding." }, 400);
  }
  let baseline = "";
  let symbol = typeof body.symbol === "string" && /^[\p{L}\p{N} ._/$+-]{1,24}$/u.test(body.symbol) ? body.symbol : mint.slice(0, 8);
  if (mode === "drop" || mode === "rise") {
    if (!threshold(mode, value, "1")) return reply({ error: "Enter a positive percentage, below 100% for a drop." }, 400);
    const entry = typeof body.entry === "string" ? body.entry.trim() : "";
    if (entry && !threshold("above", entry, "")) return reply({ error: "Enter a valid entry price." }, 400);
    if (entry) baseline = entry;
    else try {
      const quote = (await marketBatch([mint])).get(mint);
      if (!quote) return reply({ error: "No recent CoinGecko price is available to save a percentage baseline." }, 422);
      baseline = quote.price;
      symbol = quote.symbol;
    } catch { return reply({ error: "CoinGecko is unavailable. Try again shortly." }, 502); }
  }
  const target = mode === "band" && !value ? "" : threshold(mode, value, baseline);
  const upperInput = typeof body.upper === "string" ? body.upper.trim() : "";
  const upper = mode === "band" && upperInput.length <= 64 ? threshold("above", upperInput, "") || "" : "";
  if (target === null || (mode === "band" && ((!target && !upper) || (upperInput && !upper)))) {
    return reply({ error: "Enter at least one valid positive target price." }, 400);
  }
  if (mode === "band" && target && upper && !orderedBounds(target, upper)) return reply({ error: "The upper price must be greater than the lower price." }, 400);
  const result = transaction(() => {
    const existing = row("SELECT id FROM watches WHERE device=? AND wallet=? AND mint=?", device, wallet, mint);
    if (existing && body.importLocal === true) return true;
    if (!existing && ((row<{ count: number }>("SELECT count(*) AS count FROM watches WHERE device=?", device)?.count || 0) >= 25 ||
      (row<{ count: number }>("SELECT count(*) AS count FROM watches")?.count || 0) >= 600)) return false;
    if (existing) cancelPending(device, wallet, mint);
    run(`INSERT INTO watches(device,wallet,mint,symbol,mode,value,baseline,target,upper,sell_low,sell_high,receive_low,receive_high) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(device,wallet,mint) DO UPDATE SET symbol=excluded.symbol,mode=excluded.mode,value=excluded.value,
      baseline=excluded.baseline,target=excluded.target,upper=excluded.upper,sell_low=excluded.sell_low,sell_high=excluded.sell_high,receive_low=excluded.receive_low,receive_high=excluded.receive_high,active=0,checked_at=NULL`, device, wallet, mint, symbol, mode, value, baseline, target, upper, sellLow, sellHigh, receiveLow, receiveHigh);
    return true;
  });
  return result ? reply({ ok: true, target, upper, baseline }) : reply({ error: "The alert limit has been reached." }, 429);
}

function cancelPending(device: string, wallet: string, mint: string) {
  run("DELETE FROM delivery WHERE event_id IN (SELECT id FROM events WHERE device=? AND wallet=? AND mint=?)", device, wallet, mint);
}

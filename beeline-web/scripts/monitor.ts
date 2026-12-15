import { rows, run, transaction } from "../lib/alert-db.ts";
import { alertMessage, suggestedReceiveMint, suggestedSellPercent, triggerState, type Rule } from "../lib/alert-rules.ts";
import { loanKey, oracleFresh, percent, readLoans, readVault } from "../lib/lending.ts";
import { marketBatch } from "../lib/alert-prices.ts";
import { emailReady, pushReady, sendEmail, sendPush, validSubscription } from "../lib/alert-delivery.ts";

type Watch = Rule & { device: string; wallet: string };
type Delivery = { event_id: number; device: string; wallet: string; mint: string; symbol: string; message: string; attempts: number; push: string | null; email: string | null };

async function checkPrices() {
  const watches = rows<Watch>("SELECT * FROM watches ORDER BY id");
  if (!watches.length) return;
  const prices = await marketBatch([...new Set(watches.map(watch => watch.mint))]);
  const now = Date.now();
  transaction(() => {
    for (const watch of watches) {
      const price = prices.get(watch.mint)?.price;
      if (!price) continue;
      const hit = triggerState(watch, price);
      if (hit === null) continue;
      const updated = run("UPDATE watches SET active=?, checked_at=? WHERE id=? AND mode=? AND value=? AND baseline=? AND target=? AND upper=? AND active=? AND sell_low=? AND sell_high=? AND receive_low=? AND receive_high=?",
        hit, now, watch.id, watch.mode, watch.value, watch.baseline, watch.target, watch.upper || "", watch.active, watch.sell_low ?? 100, watch.sell_high ?? 25, watch.receive_low ?? "", watch.receive_high ?? "");
      if (updated.changes !== 1 || !hit || watch.active === hit) continue;
      const event = run("INSERT INTO events(device,wallet,mint,symbol,message,observed_at,sell_percent,observed_price,receive_mint) VALUES(?,?,?,?,?,?,?,?,?)",
        watch.device, watch.wallet, watch.mint, watch.symbol, alertMessage(watch, price, hit), now, suggestedSellPercent(watch, hit), price, suggestedReceiveMint(watch, hit));
      run("INSERT INTO delivery(event_id,next_at) VALUES(?,?)", event.lastInsertRowid, now);
    }
  });
}

type LoanWatch = { id: number; device: string; wallet: string; position: number; threshold: number; active: number };

async function checkLoans() {
  const watches = rows<LoanWatch>("SELECT * FROM loan_watches ORDER BY id");
  if (!watches.length) return;
  const vault = await readVault();
  if (!oracleFresh(vault)) return;

  const wallets = [...new Set(watches.map(watch => watch.wallet))];
  for (const [index, wallet] of wallets.entries()) {
    if (index > 0) await new Promise(resolve => setTimeout(resolve, 1100));
    let loans;
    try { loans = await readLoans(wallet, vault); }
    catch { break; } // Resume next cycle if the provider is unavailable or rate-limited.
    transaction(() => {
      for (const watch of watches.filter(item => item.wallet === wallet)) {
        const loan = loans.find(item => item.id === watch.position);
        const ltv = loan ? loan.ltvBps : 0;
        if (ltv === null) continue;
        const active = Number(ltv >= watch.threshold);
        const now = Date.now();
        const updated = run("UPDATE loan_watches SET active=?,checked_at=? WHERE id=? AND threshold=? AND active=?",
          active, now, watch.id, watch.threshold, watch.active);
        if (updated.changes !== 1 || !active || watch.active) continue;
        const message = "cbBTC loan #" + watch.position + " reached " + percent(ltv) +
          " LTV. Your alert is " + percent(watch.threshold) + ". Review repayment or collateral on Jupiter.";
        const event = run("INSERT INTO events(device,wallet,mint,symbol,message,observed_at) VALUES(?,?,?,?,?,?)",
          watch.device, watch.wallet, loanKey(watch.position), "cbBTC loan", message, now);
        run("INSERT INTO delivery(event_id,next_at) VALUES(?,?)", event.lastInsertRowid, now);
      }
    });
  }
}

async function deliver() {
  const jobs = rows<Delivery>(`
    SELECT d.event_id,d.attempts,e.device,e.wallet,e.mint,e.symbol,e.message,c.push,c.email FROM delivery d
    JOIN events e ON e.id=d.event_id LEFT JOIN channels c ON c.device=e.device
    WHERE d.next_at<=? ORDER BY d.event_id LIMIT 10
  `, Date.now());
  for (const job of jobs) {
    const title = job.symbol + (job.mint.startsWith("loan:") ? " LTV alert" : " price alert");
    const url = job.mint.startsWith("loan:") ? "/app?view=loans" : "/app?" + new URLSearchParams({ alert: String(job.event_id), wallet: job.wallet });
    let pushFailed = false;
    try {
      if (job.push && pushReady()) {
        try {
          const sub: unknown = JSON.parse(job.push);
          if (!validSubscription(sub)) throw new Error("Invalid subscription");
          await sendPush(sub, title, job.message, job.event_id, url);
        } catch (error) {
          const status = (error as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) run("UPDATE channels SET push=NULL WHERE device=? AND push=?", job.device, job.push);
          if (status !== 404 && status !== 410 && job.attempts < 2) throw error;
          pushFailed = true;
        }
      } else pushFailed = true;
      if (pushFailed && job.email && emailReady()) await sendEmail(job.email, title, job.message + (process.env.BEELINE_PUBLIC_URL ? "\n\nReview in Beeline: " + new URL(url, process.env.BEELINE_PUBLIC_URL).href : ""), "beeline-alert-" + job.event_id);
      run("DELETE FROM delivery WHERE event_id=?", job.event_id);
    } catch {
      if (job.attempts >= 5) run("DELETE FROM delivery WHERE event_id=?", job.event_id);
      else run("UPDATE delivery SET attempts=attempts+1,next_at=? WHERE event_id=?", Date.now() + 30_000 * 2 ** job.attempts, job.event_id);
    }
  }
}
async function tick() {
  run("INSERT INTO leases(name,expires) VALUES('heartbeat',?) ON CONFLICT(name) DO UPDATE SET expires=excluded.expires", Date.now()+180_000);
  const lease = Date.now() + 180_000;
  if (!run("INSERT INTO leases(name,expires) VALUES('monitor',?) ON CONFLICT(name) DO UPDATE SET expires=excluded.expires WHERE leases.expires<?",
    lease, Date.now()).changes) return;
  try {
    try { await checkPrices(); } catch (error) { console.warn("Price check skipped:", (error as Error).message); }
    try { await checkLoans(); } catch (error) { console.warn("Loan check skipped:", (error as Error).message); }
    await deliver();
  } finally {
    run("DELETE FROM leases WHERE name='monitor' AND expires=?", lease);
  }
}
let stopping = false;
process.once("SIGTERM", () => { stopping = true; });
process.once("SIGINT", () => { stopping = true; });
console.log("Beeline monitor started");
while (!stopping) {
  try { await tick(); } catch (error) { console.warn("Monitor tick failed:", (error as Error).message); }
  if (process.argv.includes("--once")) break;
  await new Promise(resolve => setTimeout(resolve, 30_000));
}

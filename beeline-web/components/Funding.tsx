"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight } from "lucide-react";
import { displayAmount, USDC } from "@/lib/market";

type Direction = "onramp" | "offramp";
type Quote = { id: string; fiat: number; usdc: number; expires: number; canStart: boolean };
type Payment = { reference: string; status: string; fiat: number; usdc: number; instructions?: {
  amount: number; expires: number; bankName?: string; accountName?: string; accountNumber?: string; address?: string;
} };
const localKey = "beeline-switch-active";
const terminalStates = ["COMPLETED", "FAILED", "EXPIRED", "REFUNDED", "CANCELLED"];

export function hasPendingOnRamp(wallet: string) {
  try {
    const item = JSON.parse(localStorage.getItem(localKey + ":" + wallet) || "null");
    return item?.direction === "onramp" && item?.sent === true;
  } catch { return false; }
}
const amountText = (amount: number) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 }).format(amount);

async function request<T>(payload: unknown) {
  const response = await fetch("/api/funding", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error || "OnSwitch request failed.") as Error & { reference?: string };
    error.reference = data.reference;
    throw error;
  }
  return data as T;
}

export function Funding({ wallet, initialDirection = "onramp", onSent, onDepositUpdate }: {
  wallet: string; initialDirection?: Direction; onSent: () => void; onDepositUpdate: (status: string) => void;
}) {
  const [direction, setDirection] = useState<Direction>(initialDirection);
  const [amount, setAmount] = useState(initialDirection === "onramp" ? "2000" : "");
  const [quote, setQuote] = useState<Quote>();
  const [payment, setPayment] = useState<Payment>();
  const [sessionId, setSessionId] = useState("");
  const [reference, setReference] = useState("");
  const [name, setName] = useState("");
  const [bankCode, setBankCode] = useState("");
  const [bankAccount, setBankAccount] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [phase, setPhase] = useState("");
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const lastNotified = useRef("");
  const lastInitialDirection = useRef(initialDirection);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(localKey + ":" + wallet) || "null");
      if (saved && typeof saved.id === "string" && ["onramp", "offramp"].includes(saved.direction)) {
        setDirection(saved.direction);
        setSessionId(saved.id);
        setSent(saved.sent === true);
        setReference(typeof saved.reference === "string" ? saved.reference : "");
      }
    } catch { /* Funding is available for this session. */ }
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [wallet]);

  useEffect(() => {
    if (lastInitialDirection.current === initialDirection) return;
    lastInitialDirection.current = initialDirection;
    if (!sessionId) {
      setDirection(initialDirection);
      setAmount(initialDirection === "onramp" ? "2000" : "");
    }
  }, [initialDirection, sessionId]);

  const paymentStatus = payment?.status || "";
  const terminal = terminalStates.includes(paymentStatus);
  useEffect(() => {
    if (!sessionId || terminal) return;
    let stopped = false;
    let working = false;
    async function update() {
      if (working || document.hidden) return;
      working = true;
      try {
        const next = await request<Payment>({ action: "status", id: sessionId });
        if (!stopped) { setPayment(next); setReference(next.reference); setError(""); }
      } catch (issue) {
        if (!stopped) setError(issue instanceof Error ? issue.message : "Payment status is unavailable.");
      } finally { working = false; }
    }
    void update();
    const timer = window.setInterval(update, 15_000);
    document.addEventListener("visibilitychange", update);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [sessionId, terminal]);

  useEffect(() => {
    if (!sent || !terminal || direction !== "onramp" || lastNotified.current === sessionId) return;
    lastNotified.current = sessionId;
    onDepositUpdate(paymentStatus);
  }, [direction, onDepositUpdate, paymentStatus, sent, sessionId, terminal]);

  function markSent() {
    setSent(true);
    try {
      localStorage.setItem(localKey + ":" + wallet, JSON.stringify({ id: sessionId, reference, direction, sent: true }));
    } catch { /* Keep checking while this dashboard is open. */ }
    onSent();
  }

  function remember(id: string, ref: string) {
    setReference(ref);
    setSessionId(id);
    try { localStorage.setItem(localKey + ":" + wallet, JSON.stringify({ id, reference: ref, direction })); } catch { /* Preserve in memory. */ }
  }

  function reset() {
    setSessionId(""); setSent(false); setPayment(undefined); setReference(""); setQuote(undefined); setConfirmed(false); setError("");
    setName(""); setBankCode(""); setBankAccount("");
    try { localStorage.removeItem(localKey + ":" + wallet); } catch { /* Keep the current view usable. */ }
  }

  async function getQuote(event: FormEvent) {
    event.preventDefault();
    if (phase || sessionId) return;
    setPhase("Getting quote…"); setQuote(undefined); setError(""); setConfirmed(false);
    try { setQuote(await request<Quote>({ action: "quote", direction, amount: amount.trim() })); }
    catch (issue) { setError(issue instanceof Error ? issue.message : "Could not load a quote."); }
    finally { setPhase(""); }
  }

  async function start(event: FormEvent) {
    event.preventDefault();
    if (!quote?.canStart || !confirmed || Date.now() >= quote.expires || phase || sessionId) return;
    setPhase("Creating instructions…"); setError("");
    try {
      const result = await request<Payment>({ action: "start", id: quote.id, wallet, name: name.trim(), bankCode: bankCode.trim(),
        bankAccount: bankAccount.trim(), confirmed: true });
      setPayment(result);
      remember(quote.id, result.reference);
    } catch (issue) {
      const problem = issue as Error & { reference?: string };
      setError(problem.message || "Could not verify payment instructions.");
      if (problem.reference) remember(quote.id, problem.reference);
    } finally { setPhase(""); }
  }

  const instructions = payment?.instructions && payment.instructions.expires > now ? payment.instructions : null;
  const stale = quote && quote.expires <= now;

  return <section className="dash-workspace dash-funding" aria-labelledby="funding-title">
    <div className="dash-intro"><h1 id="funding-title">Funding.</h1><p>Move between Nigerian naira and USDC on Solana with OnSwitch.</p></div>
    <div className="dash-card dash-funding-panel">
      <div className="dash-workspace-tabs" role="group" aria-label="Funding direction">
        <button type="button" disabled={!!phase || !!sessionId} className="dash-button dash-small" aria-pressed={direction === "onramp"}
          onClick={() => { setDirection("onramp"); setAmount("2000"); setQuote(undefined); setConfirmed(false); setError(""); }}>Buy USDC</button>
        <button type="button" disabled={!!phase || !!sessionId} className="dash-button dash-small" aria-pressed={direction === "offramp"}
          onClick={() => { setDirection("offramp"); setAmount(""); setQuote(undefined); setConfirmed(false); setError(""); }}>Cash out</button>
      </div>
      <p className="dash-address">{direction === "onramp" ? "Solana USDC recipient" : "Solana refund wallet"} · {wallet}</p>
      {!sessionId && <form className="dash-form" onSubmit={getQuote}>
        <label>{direction === "onramp" ? "Amount to pay (NGN)" : "Amount to send (USDC)"}
          <input value={amount} onChange={e => { setAmount(e.target.value); setQuote(undefined); setConfirmed(false); }} inputMode="decimal" required disabled={!!phase} />
        </label>
        <button className="dash-button dash-primary" disabled={!!phase}>{phase || "Get OnSwitch quote"}</button>
      </form>}
      {quote && !sessionId && <div className="dash-funding-quote">
        <strong>{direction === "onramp" ? amountText(quote.fiat) + " NGN" : amountText(quote.usdc) + " USDC"}</strong>
        <ArrowRight size={18} aria-hidden />
        <strong>{direction === "onramp" ? amountText(quote.usdc) + " USDC on Solana" : amountText(quote.fiat) + " NGN"}</strong>
        {stale && <p role="status">Quote expired. Get a fresh quote to continue.</p>}
      </div>}
      {quote?.canStart && !stale && !sessionId && <form className="dash-form dash-funding-details" onSubmit={start}>
        <label>Account holder name<input autoComplete="name" value={name} onChange={event => { setName(event.target.value); setConfirmed(false); }} required /></label>
        {direction === "offramp" && <>
          <label>Nigerian bank code<input inputMode="numeric" pattern="[0-9]{3,6}" value={bankCode} onChange={event => { setBankCode(event.target.value); setConfirmed(false); }} required /></label>
          <label>Nigerian bank account number<input inputMode="numeric" pattern="[0-9]{10}" value={bankAccount} onChange={event => { setBankAccount(event.target.value); setConfirmed(false); }} required /></label>
        </>}
        <label className="dash-funding-confirm"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
          {direction === "onramp" ? "I checked the Solana recipient and the amount to pay." : "I checked the bank account, Solana refund address, and payout amount."}</label>
        <button className="dash-button dash-primary" disabled={!!phase || !confirmed}>Create payment instructions</button>
      </form>}
      {quote && !quote.canStart && <p>Quote-only mode. Enable OnSwitch payment sessions on this deployment to continue.</p>}
      {sessionId && <div className="dash-funding-session" role="status">
        <h2>{payment?.status === "AWAITING_DEPOSIT" ? "Awaiting your transfer" : payment?.status?.replaceAll("_", " ") || "Checking payment session"}</h2>
        <p className="dash-address">Reference · {reference || "Pending"}</p>
        {payment && <p>Payment {amountText(payment.fiat)} NGN · {amountText(payment.usdc)} USDC on Solana</p>}
        {!sent && instructions?.accountNumber && <>
          <p>From your bank app, transfer exactly <strong>{amountText(instructions.amount)} NGN</strong> once before {new Date(instructions.expires).toLocaleTimeString()}.</p>
          <p>{instructions.bankName} · {instructions.accountName}</p>
          <p className="dash-address"><strong>{instructions.accountNumber}</strong></p>
        </>}
        {instructions?.address && <>
          <p>From your wallet, send exactly <strong>{amountText(instructions.amount)} USDC on Solana</strong> once before {new Date(instructions.expires).toLocaleTimeString()}.</p>
          <p className="dash-address">Deposit address · <strong>{instructions.address}</strong></p>
          <p className="dash-address">USDC mint · {USDC}</p>
        </>}
        {payment?.status === "AWAITING_DEPOSIT" && !sent && !instructions && <p>Payment instructions expired or could not be verified. Check for an updated status before sending anything.</p>}
        {direction === "onramp" && paymentStatus === "AWAITING_DEPOSIT" && instructions?.accountNumber && !sent &&
          <button type="button" className="dash-button dash-primary" onClick={markSent}>I’ve sent the money</button>}
        {direction === "onramp" && sent && !terminal && <p>Transfer reported. Waiting for OnSwitch confirmation.</p>}
        {terminal && <button type="button" className="dash-button dash-small" onClick={reset}>New quote</button>}
      </div>}
      {error && <p className="dash-error" role="alert">{error}</p>}
    </div>
  </section>;
}

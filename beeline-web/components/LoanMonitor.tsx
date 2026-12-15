"use client";
import { useEffect, useState } from "react";
import type { getWallets } from "@wallet-standard/app";
import { LendingActions } from "@/components/LendingActions";
import { ArrowUpRight, BellRing } from "lucide-react";
import { displayAmount, formatUsd } from "@/lib/market";
import { percent, positionUrl, type LendingVault, type Loan, type LoanAlert, type LoanRule } from "@/lib/lending";

type Snapshot = { vault: LendingVault; loans: Loan[]; rules: LoanRule[]; events: LoanAlert[]; marketPrice: string | null; online: boolean };

type Wallet = ReturnType<ReturnType<typeof getWallets>["get"]>[number];

export function LoanMonitor({ address, wallet }: { address: string; wallet: Wallet | null }) {
  const [data, setData] = useState<Snapshot>();
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [editor, setEditor] = useState<{ id: number; value: string }>();
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const url = "/api/lending?wallet=" + address;

  useEffect(() => {
    const controller = new AbortController();
    let working = false;
    async function update() {
      if (working || document.hidden) return;
      working = true;
      try {
        const response = await fetch(url, { signal: controller.signal, cache: "no-store" });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load the loan monitor.");
        if (!controller.signal.aborted) { setData(body); setError(""); }
      } catch (problem) {
        if (!controller.signal.aborted) setError(problem instanceof Error ? problem.message : "Could not load the loan monitor.");
      } finally { working = false; }
    }
    void update();
    const timer = window.setInterval(update, 30_000);
    document.addEventListener("visibilitychange", update);
    return () => { controller.abort(); window.clearInterval(timer); document.removeEventListener("visibilitychange", update); };
  }, [url, refresh]);

  async function change(action: "save" | "remove", position: number, threshold?: number) {
    setSaving(true);
    setFormError("");
    try {
      const response = await fetch("/api/lending", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, position, threshold, wallet: address }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not update the alert.");
      setEditor(undefined);
      setRefresh(n => n + 1);
    } catch (problem) {
      setFormError(problem instanceof Error ? problem.message : "Could not update the alert.");
    } finally { setSaving(false); }
  }

  return <section className="dash-workspace dash-loans" aria-labelledby="loan-title">
    <div className="dash-intro">
      <h1 id="loan-title">Loan monitor.</h1>
      <p>Track the health of your cbBTC collateral and USDC debt on Jupiter Lend.</p>
    </div>
    {error && <p className="dash-error" role="alert">{error} <button className="dash-button dash-small" onClick={() => setRefresh(n => n + 1)}>Try again</button></p>}
    {!data && !error && <p role="status">Checking your Jupiter Lend positions…</p>}
    {data && !error && <>
      <div className="dash-loan-metrics">
        <div><span>Market price · CoinGecko</span><strong>{data.marketPrice ? formatUsd(data.marketPrice) : "Unavailable"}</strong></div>
        <div><span>Vault liquidation threshold</span><strong>{percent(data.vault.liquidationBps)}</strong></div>
        <div><span>Borrow rate · Jupiter</span><strong>{data.vault.borrowApyBps === null ? "Unavailable" : percent(data.vault.borrowApyBps)}</strong></div>
      </div>
      {!data.online && <p role="status">The background alert worker is offline.</p>}
      {data.events.length > 0 && <div className="dash-trigger-alerts" role="log" aria-label="Loan alerts">
        {data.events.map(event => <div className="dash-alert" key={event.id}>
          <BellRing size={18} aria-hidden /><span><strong>{event.message}</strong> <time>{new Date(event.observed_at).toLocaleString()}</time></span>
          {data.loans.some(loan => loan.id === event.position)
            ? <a className="dash-button dash-small" href={"#loan-" + event.position}>Review loan</a>
            : <a className="dash-button dash-small" href={positionUrl(event.position)} target="_blank" rel="noreferrer">View on Jupiter <ArrowUpRight size={16} aria-hidden /></a>}
        </div>)}
      </div>}
      <details className="dash-disclosure dash-support" open={data.loans.length === 0 ? true : undefined}>
        <summary>Open a cbBTC / USDC loan</summary>
        <p>Deposit cbBTC as collateral and optionally borrow USDC in the same transaction.</p>
        <LendingActions wallet={wallet} address={address} scope="open" onConfirmed={() => setRefresh(n => n + 1)} />
      </details>
      {data.loans.map(loan => {
        const rule = data.rules.find(watch => watch.position === loan.id);
        const buffer = loan.ltvBps === null ? null : data.vault.liquidationBps - loan.ltvBps;
        const debt = BigInt(loan.debt) > 0n;
        return <article className="dash-card dash-loan" key={loan.id} id={"loan-" + loan.id}>
          <div className="dash-preview-heading">
            <div><h2>cbBTC → USDC</h2><p>Jupiter position #{loan.id}</p></div>
            <a className="dash-button dash-small" href={positionUrl(loan.id)} target="_blank" rel="noreferrer">View on Jupiter <ArrowUpRight size={16} aria-hidden /></a>
          </div>
          <dl className="dash-loan-metrics">
            <div><dt>Collateral</dt><dd>{displayAmount(loan.collateral, 8)} cbBTC</dd></div>
            <div><dt>Debt</dt><dd>{displayAmount(loan.debt, 6)} USDC</dd></div>
            <div><dt>Estimated LTV · Jupiter oracle</dt><dd>{loan.ltvBps === null ? "Unavailable" : percent(loan.ltvBps)}</dd></div>
            <div><dt>Distance to threshold</dt><dd>{buffer === null ? "Unavailable" : buffer <= 0 ? "At or above threshold" : (buffer / 100).toFixed(2) + " points"}</dd></div>
          </dl>
          <details className="dash-disclosure dash-loan-manage">
            <summary>Manage loan</summary>
            <LendingActions wallet={wallet} address={address} scope="manage" position={loan.id} onConfirmed={() => setRefresh(n => n + 1)} />
          </details>
          {loan.ltvBps === null && <p role="status">Beeline is waiting for a fresh oracle reading or usable collateral data.</p>}
          {rule && <p role="status">Alert at {percent(rule.threshold)} LTV{rule.active ? " · threshold reached" : ""}{rule.checked_at ? " · last checked " + new Date(rule.checked_at).toLocaleTimeString() : ""}.</p>}
          {debt && <button type="button" className="dash-button dash-small" aria-expanded={editor?.id === loan.id}
            onClick={() => { setFormError(""); setEditor(editor?.id === loan.id ? undefined : { id: loan.id, value: String((rule?.threshold ?? Math.max(1, data.vault.liquidationBps - 500)) / 100) }); }}>
            <BellRing size={16} aria-hidden /> {rule ? "Edit LTV alert" : "Set LTV alert"}
          </button>}
          {rule && <button type="button" className="dash-button dash-small" disabled={saving} onClick={() => void change("remove", loan.id)}>Remove alert</button>}
          {editor?.id === loan.id && <form className="dash-form" onSubmit={event => {
            event.preventDefault();
            const input = editor.value.trim();
            if (!/^\d{1,3}(\.\d{1,2})?$/.test(input)) { setFormError("Enter an LTV percentage with up to two decimal places."); return; }
            void change("save", loan.id, Math.round(Number(input) * 100));
          }}>
            <label>Notify me at LTV (%)<input autoFocus inputMode="decimal" value={editor.value}
              onChange={event => setEditor({ id: loan.id, value: event.target.value })} required /></label>
            <button className="dash-button dash-primary" disabled={saving}>Save LTV alert</button>
          </form>}
        </article>;
      })}
      {formError && <p className="dash-error" role="alert">{formError}</p>}
      <p>Jupiter determines liquidation. Your wallet approves each transaction before it is sent to Solana.</p>
    </>}
    <section className="dash-card dash-loan">
      <h2>Earn with USDC</h2>
      <p>Supply USDC to Jupiter Earn for a variable yield or withdraw from an existing Earn position.</p>
      <LendingActions wallet={wallet} address={address} scope="earn" onConfirmed={() => setRefresh(n => n + 1)} />
    </section>
  </section>;
}

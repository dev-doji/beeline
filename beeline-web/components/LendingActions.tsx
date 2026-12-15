"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { getWallets } from "@wallet-standard/app";
import { getBase58Decoder } from "@solana/kit";
import { displayAmount, rawAmount } from "@/lib/market";
import { percent } from "@/lib/lending";

type Wallet = ReturnType<ReturnType<typeof getWallets>["get"]>[number];
type Signer = { supportedTransactionVersions: readonly (number | string)[]; signAndSendTransaction: (input: {
  account: Wallet["accounts"][number]; chain: "solana:mainnet"; transaction: Uint8Array;
}) => Promise<readonly { signature: Uint8Array }[]> };
type Prepared = { transaction: string; version: number | "legacy"; projectedLtv: number | null; expires: number;
  description: string };
const actions = {
  open: { label: "Open loan", asset: "cbBTC", decimals: 8 },
  add: { label: "Add collateral", asset: "cbBTC", decimals: 8 },
  withdraw: { label: "Withdraw collateral", asset: "cbBTC", decimals: 8 },
  borrow: { label: "Borrow", asset: "USDC", decimals: 6 },
  repay: { label: "Repay", asset: "USDC", decimals: 6 },
  earnDeposit: { label: "Supply", asset: "USDC", decimals: 6 },
  earnWithdraw: { label: "Withdraw", asset: "USDC", decimals: 6 },
} as const;
type Action = keyof typeof actions;
type TxStatus = "pending" | "confirmed" | "failed";

async function call<T>(data: unknown): Promise<T> {
  const result = await fetch("/api/lending/transaction", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
  const body = await result.json();
  if (!result.ok) throw new Error(body.error || "Transaction request failed.");
  return body;
}

export function LendingActions({ wallet, address, scope, position, onConfirmed }: {
  wallet: Wallet | null; address: string; scope: "open" | "manage" | "earn"; position?: number; onConfirmed: () => void;
}) {
  const [action, setAction] = useState<Action>(scope === "open" ? "open" : scope === "earn" ? "earnDeposit" : "add");
  const [amount, setAmount] = useState("");
  const [borrow, setBorrow] = useState("");
  const [prepared, setPrepared] = useState<Prepared>();
  const [phase, setPhase] = useState("");
  const [signature, setSignature] = useState("");
  const [status, setStatus] = useState<TxStatus>();
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const alive = useRef(false);
  const locked = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const account = wallet?.accounts.find(item => item.address === address && item.chains.includes("solana:mainnet"));
  const signer = wallet?.features["solana:signAndSendTransaction"] as Signer | undefined;
  if (!account || !signer) return <p>Connect a Solana wallet with transaction approval to manage this position in Beeline.</p>;
  const options: Action[] = scope === "earn" ? ["earnDeposit", "earnWithdraw"] : scope === "manage" ? ["add", "borrow", "repay", "withdraw"] : ["open"];
  const selected = actions[action];

  function reset() {
    setPrepared(undefined); setSignature(""); setStatus(undefined); setError(""); setUncertain(false);
  }

  async function prepare(event: FormEvent) {
    event.preventDefault();
    if (locked.current || uncertain) return;
    const raw = rawAmount(amount.trim(), selected.decimals);
    const debt = action === "open" && borrow.trim() ? rawAmount(borrow.trim(), 6) : 0n;
    if (raw === null || raw <= 0n || debt === null) {
      setError("Enter a positive amount with the token’s allowed decimal precision.");
      return;
    }
    reset();
    locked.current = true;
    setPhase("Preparing…");
    try {
      const next = await call<Omit<Prepared, "description">>({ action, signer: address, position, amount: String(raw), borrowAmount: String(debt) });
      if (!signer?.supportedTransactionVersions.includes(next.version)) throw new Error("This wallet does not support the prepared transaction version.");
      if (alive.current) setPrepared({ ...next, description: action === "open"
        ? "Deposit " + displayAmount(String(raw), 8) + " cbBTC" + (debt > 0n ? " and borrow " + displayAmount(String(debt), 6) + " USDC" : "")
        : selected.label + " " + displayAmount(String(raw), selected.decimals) + " " + selected.asset });
    } catch (problem) { if (alive.current) setError(problem instanceof Error ? problem.message : "Could not prepare this action."); }
    finally { locked.current = false; if (alive.current) setPhase(""); }
  }

  async function confirmStatus(id: string) {
    const result = await call<{ status: TxStatus }>({ action: "status", signature: id });
    if (!alive.current) return result.status;
    setStatus(result.status);
    if (result.status === "confirmed") onConfirmed();
    return result.status;
  }

  async function approve() {
    if (!prepared || !signer || !account || locked.current) return;
    if (Date.now() >= prepared.expires) {
      setPrepared(undefined); setError("This review expired. Prepare a fresh transaction.");
      return;
    }
    locked.current = true;
    setError("");
    setPhase("Check your wallet…");
    try {
      const transaction = Uint8Array.from(atob(prepared.transaction), value => value.charCodeAt(0));
      const [result] = await signer.signAndSendTransaction({ account, chain: "solana:mainnet", transaction });
      if (!result?.signature || result.signature.length !== 64) throw new Error("No valid transaction signature was returned.");
      if (!alive.current) return;
      const id = getBase58Decoder().decode(result.signature);
      setSignature(id);
      setStatus("pending");
      setPhase("Checking confirmation…");
      for (let i = 0; i < 5 && alive.current; i++) {
        if (await confirmStatus(id) !== "pending") break;
        if (i < 4) await new Promise(resolve => setTimeout(resolve, 1600));
      }
    } catch (problem) {
      if (alive.current) {
        const code = (problem as { code?: number })?.code;
        if (code === 4001) setError("Wallet approval was declined.");
        else {
          setUncertain(true);
          setError("Check your wallet activity or the transaction link before starting another action.");
        }
      }
    } finally {
      locked.current = false;
      if (alive.current) { setPhase(""); setPrepared(undefined); }
    }
  }

  return <div className="dash-lend-actions">
    {!prepared && !signature && !uncertain && <form className="dash-form" onSubmit={prepare}>
      {options.length > 1 && <label>Action<select value={action} disabled={!!phase} onChange={event => {
        reset(); setAmount(""); setAction(event.target.value as Action);
      }}>{options.map(key => <option key={key} value={key}>{actions[key].label}</option>)}</select></label>}
      <label>{action === "open" ? "Collateral (cbBTC)" : "Amount (" + selected.asset + ")"}
        <input value={amount} disabled={!!phase} onChange={event => setAmount(event.target.value)} inputMode="decimal" placeholder="0.00" required />
      </label>
      {action === "open" && <label>Borrow amount (USDC, optional)
        <input value={borrow} disabled={!!phase} onChange={event => setBorrow(event.target.value)} inputMode="decimal" placeholder="0.00" />
      </label>}
      <button className="dash-button dash-primary" disabled={!!phase}>{phase || "Review " + (scope === "open" ? "loan" : "transaction")}</button>
    </form>}
    {prepared && <div className="dash-lend-review">
      <p><strong>{prepared.description}</strong></p>
      {prepared.projectedLtv !== null && <p>Estimated LTV after the transaction {percent(prepared.projectedLtv)}.</p>}
      <p>Jupiter Lend · Solana Mainnet · {address.slice(0, 6)}…{address.slice(-4)}</p>
      <button type="button" className="dash-button dash-primary" disabled={!!phase} onClick={approve}>{phase || "Approve in " + wallet?.name}</button>
      <button type="button" className="dash-button" disabled={!!phase} onClick={reset}>Cancel</button>
    </div>}
    {signature && <p role="status">
      {status === "confirmed" ? "Confirmed on Solana." : status === "failed" ? "Solana reported that the transaction failed." : "Transaction pending."}
      {" "}<a href={"https://explorer.solana.com/tx/" + signature} target="_blank" rel="noreferrer">View transaction</a>
      {status === "pending" && !phase && <> · <button type="button" className="dash-text-button" onClick={() => void confirmStatus(signature).catch(() => setError("Confirmation is temporarily unavailable."))}>Check status</button></>}
      {status !== "pending" && <> · <button type="button" className="dash-text-button" onClick={reset}>New action</button></>}
    </p>}
    {uncertain && !signature && <button type="button" className="dash-text-button" onClick={reset}>I checked my wallet</button>}
    {error && <p className="dash-error" role="alert">{error}</p>}
  </div>;
}

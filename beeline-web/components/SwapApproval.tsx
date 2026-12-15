"use client";

import { useEffect, useRef, useState } from "react";
import { displayAmount } from "@/lib/market";
import type { getWallets } from "@wallet-standard/app";

type Wallet = ReturnType<ReturnType<typeof getWallets>["get"]>[number];
type Account = Wallet["accounts"][number];
type Signer = { supportedTransactionVersions: readonly (number | string)[]; signTransaction: (input: {
  account: Account; chain: "solana:mainnet"; transaction: Uint8Array;
}) => Promise<readonly { signedTransaction: Uint8Array }[]> };
type Order = { id: string; transaction: string; expires: number; minimum: string; output: string };
type Result = { state: "confirmed" | "failed" | "unknown"; signature?: string; received?: string };

async function request<T>(body: unknown): Promise<T> {
  const response = await fetch("/api/swap", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Swap request failed.");
  return data;
}

export function SwapApproval({ wallet, address, inputMint, outputMint, amount, inputLabel, inputDecimals,
  outputLabel, outputDecimals, setBusy, onConfirmed }: {
  wallet: Wallet; address: string; inputMint: string; outputMint: string; amount: string;
  inputLabel: string; inputDecimals: number; outputLabel: string; outputDecimals: number;
  setBusy: (busy: boolean) => void; onConfirmed: (result: { signature?: string; received?: string }) => void;
}) {
  const [order, setOrder] = useState<Order>();
  const [stage, setStage] = useState<"preparing" | "signing" | "submitting">();
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState("");
  const mounted = useRef(false);
  const running = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; setBusy(false); };
  }, [setBusy]);

  const signer = wallet.features["solana:signTransaction"] as Signer | undefined;
  const account = wallet.accounts.find(item => item.address === address && item.chains.includes("solana:mainnet"));
  if (!account || !signer?.supportedTransactionVersions.includes(0)) {
    return <p>This wallet can’t approve this swap in Beeline. If you use Phantom, open its Swap tab and select {inputLabel} and {outputLabel} to review a fresh quote.</p>;
  }

  async function prepare() {
    if (running.current) return;
    running.current = true;
    setError("");
    setStage("preparing");
    setBusy(true);
    try {
      const next = await request<Order>({ action: "prepare", inputMint, outputMint, amount, taker: address });
      if (mounted.current) setOrder(next);
    } catch (err) {
      if (mounted.current) setError(err instanceof Error ? err.message : "Could not prepare a swap.");
    } finally {
      running.current = false;
      if (mounted.current) { setStage(undefined); setBusy(false); }
    }
  }

  async function approve() {
    if (!order || !signer || !account || running.current) return;
    if (!wallet.accounts.some(item => item.address === address && item.chains.includes("solana:mainnet"))) {
      setOrder(undefined);
      setError("Your connected account changed. Select the holding in your current wallet.");
      return;
    }
    if (Date.now() >= order.expires) {
      setOrder(undefined);
      setError("The quote expired. Prepare a fresh swap.");
      return;
    }
    running.current = true;
    setStage("signing");
    setBusy(true);
    setError("");
    let submitted = false;
    try {
      const transaction = Uint8Array.from(atob(order.transaction), value => value.charCodeAt(0));
      const [signed] = await signer.signTransaction({ transaction, account, chain: "solana:mainnet" });
      if (!mounted.current) return;
      if (!signed?.signedTransaction?.length) throw new Error("No wallet signature was returned.");
      if (Date.now() >= order.expires) throw new Error("The quote expired before submission. Prepare a fresh swap.");
      setStage("submitting");
      submitted = true;
      const outcome = await request<Result>({ action: "execute", id: order.id, signedTransaction: btoa(String.fromCharCode(...signed.signedTransaction)) });
      if (mounted.current) {
        setResult(outcome);
        if (outcome.state === "confirmed") onConfirmed(outcome);
      }
    } catch (err) {
      if (mounted.current) {
        if (submitted) setResult({ state: "unknown" });
        else setError(err instanceof Error ? err.message : "Wallet approval was interrupted.");
      }
    } finally {
      running.current = false;
      if (mounted.current) { setStage(undefined); setBusy(false); setOrder(undefined); }
    }
  }

  return <div className="dash-swap-approval">
    {!order && !result && <button type="button" className="dash-button dash-primary" onClick={prepare} disabled={!!stage}>
      {stage === "preparing" ? "Preparing…" : "Prepare swap"}
    </button>}
    {order && <div>
      <p>Sell <strong>{displayAmount(amount, inputDecimals)} {inputLabel}</strong> from {address.slice(0, 6)}…{address.slice(-4)}.</p>
      <p>Estimated output <strong>{displayAmount(order.output, outputDecimals)} {outputLabel}</strong> · Minimum received <strong>{displayAmount(order.minimum, outputDecimals)} {outputLabel}</strong></p>
      <button type="button" className="dash-button dash-primary" onClick={approve} disabled={!!stage}>
        {stage === "signing" ? "Check your wallet…" : stage === "submitting" ? "Submitting…" : "Approve in " + wallet.name}
      </button>
      <button type="button" className="dash-button" onClick={() => setOrder(undefined)} disabled={!!stage}>Cancel</button>
    </div>}
    {result && <p role="status">
      {result.state === "confirmed" ? "Swap confirmed." : result.state === "failed" ? "Jupiter reported that the swap failed." : "Confirmation is pending or unknown. Check your wallet or the explorer before trying again."}
      {result.signature && <> <a target="_blank" rel="noreferrer" href={"https://explorer.solana.com/tx/" + result.signature}>View transaction</a></>}
    </p>}
    {error && <p className="dash-error" role="alert">{error}</p>}
    {(error || result?.state === "failed") && wallet.name === "Phantom" &&
      <p>You can also open Phantom’s Swap tab and select {inputLabel} → {outputLabel} for a fresh quote.</p>}
  </div>;
}

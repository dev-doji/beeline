"use client";

import { Fragment, useEffect, useRef, useState, type FormEvent } from "react";
import { getWallets } from "@wallet-standard/app";
import { ArrowRight, ArrowUpRight, BellRing, ChevronDown, Droplets, Wallet, X } from "lucide-react";
import { Funding, hasPendingOnRamp } from "@/components/Funding";
import { LoanMonitor } from "@/components/LoanMonitor";
import { SwapApproval } from "@/components/SwapApproval";
import { PriceChart } from "@/components/PriceChart";
import { BeeMark } from "@/components/BeeMark";
import { displayAmount, exitAssets, formatUsd, isAddress, rawAmount, referenceProceeds, SOL, USDC, type Holding, type Market, type Quote } from "@/lib/market";
import "./dashboard.css";

type Wallet = ReturnType<ReturnType<typeof getWallets>["get"]>[number];
type Accounts = Wallet["accounts"];
import { priceForPositionTarget, threshold, type Rule, type AlertEvent } from "@/lib/alert-rules";
type AlertSettings = { rules: Rule[]; events: AlertEvent[]; push: boolean; pushKey: string; emailAvailable: boolean; email: string; online: boolean };
type AssetData = Record<string, { symbol: string; price: string | null }>;
type WalletPrices = Record<"SOL" | "USDC", number | null>;
const nairaPrice = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN" });

type TargetUnit = "usd" | "percent";
type TriggerEditor = {
  id: string; price: string; upper: string; entry: string;
  lowUnit: TargetUnit; highUnit: TargetUnit; sellLow: number | ""; sellHigh: number | ""; receiveLow: string; receiveHigh: string;
};

function editTrigger(id: string, mint: string, rule?: Rule): TriggerEditor {
  const fallback = exitAssets.find(asset => asset.mint !== mint)?.mint || "";
  const upperOnly = rule?.mode === "above" || rule?.mode === "rise";
  return {
    id,
    price: upperOnly ? "" : rule?.value || "",
    upper: upperOnly ? rule?.value || "" : rule?.upper || "",
    entry: rule?.baseline || "",
    lowUnit: rule?.mode === "drop" ? "percent" : "usd",
    highUnit: rule?.mode === "rise" ? "percent" : "usd",
    sellLow: rule?.sell_low ?? 100,
    sellHigh: rule?.sell_high ?? 25,
    receiveLow: rule?.receive_low || fallback,
    receiveHigh: rule?.receive_high || fallback,
  };
}

type SwapAsset = Pick<Holding, "mint" | "label" | "decimals">;

const demo = process.env.NEXT_PUBLIC_BEELINE_DEVNET === "true";
const walletChain = demo ? "solana:devnet" : "solana:mainnet";
const walletPreference = "beeline:wallet:" + walletChain;
type WalletConnect = { connect: (input?: { silent?: boolean }) => Promise<{ accounts: Accounts }> };

function savedWallet() {
  try { return localStorage.getItem(walletPreference); } catch { return null; }
}

function rememberWallet(name?: string) {
  try {
    if (name) localStorage.setItem(walletPreference, name);
    else localStorage.setItem(walletPreference, "");
  } catch { /* The live connection still works without browser storage. */ }
}

function isSolanaWallet(wallet: Wallet) {
  return wallet.chains.includes(walletChain) && "standard:connect" in wallet.features;
}

function walletAddress(accounts: Accounts) {
  return accounts.find(account => account.chains.includes(walletChain))?.address || "";
}

async function getData<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { cache: "no-store", signal });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}

function message(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong.";
}

export function Dashboard() {
  const [wallets, setWallets] = useState<readonly Wallet[]>([]);
  const [activeWallet, setActiveWallet] = useState<Wallet | null>(null);
  const [address, setAddress] = useState("");
  const [cashOut, setCashOut] = useState(false);
  const [fundingMounted, setFundingMounted] = useState(false);
  const [fundingNotice, setFundingNotice] = useState("");
  const [balanceRevision, setBalanceRevision] = useState(0);
  const [restoring, setRestoring] = useState(true);
  const manualSelection = useRef(0);
  const triedWallets = useRef(new WeakSet<Wallet>());
  const [view, setView] = useState<"holdings" | "loans" | "funding">("holdings");
  useEffect(() => { const section = new URLSearchParams(location.search).get("view"); if (!demo && (section === "loans" || section === "funding")) setView(section); }, []);
  const [input, setInput] = useState("");
  useEffect(() => {
    const query = new URLSearchParams(location.search);
    const wallet = query.get("wallet") || "";
    if (query.has("alert") && isAddress(wallet)) {
      setInput(wallet);
      setAddress(current => current || wallet);
    }
  }, []);
  const [phantomLink, setPhantomLink] = useState("");
  const [connecting, setConnecting] = useState<Wallet | null>(null);
  const [walletError, setWalletError] = useState("");
  const walletPicker = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (/Android|iPhone|iPad/i.test(navigator.userAgent) && location.protocol === "https:") {
      const app = encodeURIComponent(new URL("/app", location.origin).href);
      const ref = encodeURIComponent(location.origin);
      setPhantomLink("https://phantom.com/ul/browse/" + app + "?ref=" + ref);
    }
    const registry = getWallets();
    const sync = () => setWallets(registry.get().filter(isSolanaWallet));
    const unregister = registry.on("unregister", (...removed) => {
      if (activeWallet && removed.includes(activeWallet)) { setActiveWallet(null); setAddress(""); }
      sync();
    });
    const register = registry.on("register", sync);
    sync();
    return () => { register(); unregister(); };
  }, [activeWallet]);

  useEffect(() => {
    if (!activeWallet) return;
    const events = activeWallet.features["standard:events"] as {
      on: (event: "change", callback: (value: { accounts?: Accounts }) => void) => () => void;
    } | undefined;
    function sync(accounts: Accounts) {
      const next = walletAddress(accounts);
      setAddress(next);
      if (!next) {
        manualSelection.current++;
        setActiveWallet(null);
        setView("holdings");
      }
    }
    sync(activeWallet.accounts);
    return events?.on("change", change => { if (change.accounts) sync(change.accounts); });
  }, [activeWallet]);

  useEffect(() => {
    if (address && hasPendingOnRamp(address)) {
      setFundingMounted(true);
      setFundingNotice("Checking your OnSwitch transfer. Your balance updates automatically.");
    } else {
      setFundingNotice("");
    }
  }, [address]);

  useEffect(() => {
    if (activeWallet) { setRestoring(false); return; }
    const name = savedWallet() ?? "Phantom";
    if (!name) { setRestoring(false); return; }
    const wallet = wallets.find(item => item.name === name);
    if (!wallet) {
      const timeout = window.setTimeout(() => setRestoring(false), 1200);
      return () => window.clearTimeout(timeout);
    }
    if (triedWallets.current.has(wallet)) return;
    triedWallets.current.add(wallet);
    const selection = manualSelection.current;
    const feature = wallet.features["standard:connect"] as WalletConnect;
    const timeout = window.setTimeout(() => setRestoring(false), 1200);
    const current = () => manualSelection.current === selection;
    void (async () => {
      try {
        const next = walletAddress(wallet.accounts) || walletAddress((await feature.connect({ silent: true })).accounts);
        if (next && current()) { setActiveWallet(wallet); setAddress(next); }
      } catch { /* An untrusted or locked wallet can be connected from the picker. */ }
      finally { window.clearTimeout(timeout); if (current()) setRestoring(false); }
    })();
  }, [wallets, activeWallet]);

  async function connect(wallet: Wallet) {
    manualSelection.current++;
    setRestoring(false);
    setWalletError("");
    setConnecting(wallet);
    try {
      const feature = wallet.features["standard:connect"] as WalletConnect;
      const next = walletAddress((await feature.connect()).accounts);
      if (!next) throw new Error(demo ? "Select a Solana Devnet account or paste its public address." : "Select a Solana mainnet account in your wallet.");
      walletPicker.current?.close();
      rememberWallet(wallet.name);
      setActiveWallet(wallet);
      setAddress(next);
    } catch (err) { setWalletError(message(err)); }
    finally { setConnecting(null); }
  }

  async function disconnect() {
    manualSelection.current++;
    rememberWallet();
    setRestoring(false);
    setFundingMounted(false);
    setFundingNotice("");
    setView("holdings");
    const feature = activeWallet?.features["standard:disconnect"] as { disconnect: () => Promise<void> } | undefined;
    setActiveWallet(null);
    setAddress("");
    setError("");
    try { await feature?.disconnect(); } catch { /* Local session has already been cleared. */ }
  }

  function watchAddress(event: FormEvent) {
    event.preventDefault();
    const value = input.trim();
    if (!isAddress(value)) { setError("Enter a valid Solana public address."); return; }
    manualSelection.current++;
    rememberWallet();
    setRestoring(false);
    setFundingMounted(false);
    setFundingNotice("");
    setActiveWallet(null);
    setError("");
    setAddress(value);
  }

  return (
    <div className="dashboard">
      <header className="dash-header">
        <a href="/" className="dash-brand" aria-label="Beeline home">
          <span className="dash-brand-icon"><BeeMark size={26} onDark /></span> Beeline
        </a>
        {address && <button className="dash-button dash-small" onClick={disconnect}>{activeWallet ? "Disconnect" : "Clear address"}</button>}
      </header>
      {restoring && !address ? <p className="dash-alert" role="status">Reconnecting your wallet…</p> : !address ? (
        <section className="dash-card dash-onboarding">
          <div className="dash-feature-icon"><Wallet size={23} aria-hidden /></div>
          <h1>Connect wallet</h1>
          <p>Choose a Solana wallet to see your holdings and preview a swap.</p>
          <div className="dash-actions">
            <button type="button" className="dash-button dash-primary" aria-haspopup="dialog" onClick={() => {
              setWalletError("");
              walletPicker.current?.showModal();
            }}><Wallet size={18} aria-hidden /> Connect wallet</button>
          </div>
          <dialog ref={walletPicker} className="dash-wallet-picker" aria-labelledby="wallet-picker-title"
            onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
            <div className="dash-picker-content">
              <header className="dash-picker-header">
                <h2 id="wallet-picker-title">Connect wallet</h2>
                <button type="button" className="dash-button dash-picker-close" aria-label="Close wallet picker"
                  onClick={() => walletPicker.current?.close()}><X size={20} aria-hidden /></button>
              </header>
              {wallets.length ? (
                <ul className="dash-picker-list" aria-label="Detected Solana wallets">
                  {wallets.map((wallet, index) => (
                    <li key={wallet.name + index}>
                      <button type="button" className="dash-button dash-picker-wallet" disabled={!!connecting} onClick={() => connect(wallet)}>
                        {wallet.icon.startsWith("data:image/") ? <img src={wallet.icon} alt="" width={24} height={24} /> : <Wallet size={22} aria-hidden />}
                        <span>{connecting === wallet ? "Check " + wallet.name + "…" : wallet.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No Solana wallet detected. Enable a compatible wallet extension or open Beeline from your wallet’s browser.</p>
              )}
              {!wallets.length && phantomLink && <a className="dash-button dash-primary" href={phantomLink}>Open in Phantom</a>}
              {walletError && <p className="dash-error" role="alert">{walletError}</p>}
            </div>
          </dialog>
          <details className="dash-disclosure">
            <summary>Use a public address <ChevronDown size={16} aria-hidden /></summary>
            <form onSubmit={watchAddress} className="dash-form">
              <label>Solana address<input value={input} onChange={e => setInput(e.target.value)} placeholder="Paste an address" required /></label>
              <button className="dash-button" disabled={!!connecting}>View holdings</button>
            </form>
          </details>
          {error && <p className="dash-error" role="alert">{error}</p>}
        </section>
      ) : <>
        {demo && <p className="dash-alert">Devnet demo · Test SOL balances use CoinGecko’s mainnet SOL reference price. Use simulated exits to try the flow without sending a transaction.</p>}
        <nav className="dash-workspace-tabs" aria-label="Beeline workspace">
          <button type="button" className="dash-button dash-small" aria-pressed={view === "holdings"} onClick={() => setView("holdings")}>Holdings</button>
          {!demo && <><button type="button" className="dash-button dash-small" aria-pressed={view === "loans"} onClick={() => setView("loans")}>Loans</button>
          {activeWallet && <button type="button" className="dash-button dash-small" aria-pressed={view === "funding"} onClick={() => { setCashOut(false); setFundingMounted(true); setView("funding"); }}>Funding</button>}</>}
        </nav>
        {view === "holdings" && fundingNotice && <p className="dash-alert" role="status">{fundingNotice}</p>}
        <Holdings showWorkspace={view === "holdings" || (view === "funding" && !activeWallet)} key={address} address={address} wallet={activeWallet} label={activeWallet?.name || "Public address"}
          balanceRevision={balanceRevision} onCashOut={() => { setCashOut(true); setFundingMounted(true); setView("funding"); }} />
        {view === "loans" && <LoanMonitor key={address} address={address} wallet={activeWallet} />}
        {activeWallet && (view === "funding" || fundingMounted) && <div hidden={view !== "funding"}>
          <Funding key={address} wallet={address} initialDirection={cashOut ? "offramp" : "onramp"}
            onSent={() => {
              setFundingNotice("Waiting for OnSwitch to confirm your transfer. Your balance updates automatically.");
              setBalanceRevision(value => value + 1);
              setView("holdings");
              const url = new URL(location.href);
              if (url.searchParams.get("view") === "funding") {
                url.searchParams.delete("view");
                history.replaceState(history.state, "", url);
              }
            }} onDepositUpdate={status => {
              setFundingNotice(status === "COMPLETED"
                ? "OnSwitch confirmed your deposit. Your wallet balance is refreshing."
                : "OnSwitch reported " + status.toLowerCase() + ". Open Funding for details.");
              setBalanceRevision(value => value + 1);
            }} />
        </div>}
      </>}
    </div>
  );
}

function Holdings({ address, label, wallet, onCashOut, showWorkspace, balanceRevision }: {
  address: string; label: string; wallet: Wallet | null; onCashOut: () => void; showWorkspace: boolean; balanceRevision: number;
}) {
  const [holdings, setHoldings] = useState<Holding[]>([]);
  const [receipt, setReceipt] = useState<SaleReceipt>();
  const handledAlert = useRef<number | null>(null);
  const [sellReview, setSellReview] = useState<{ id: string; alert: AlertEvent; revision: number }>();
  const [selected, setSelected] = useState("");
  const [jump, setJump] = useState<{ id: string; section: "asset" | "exit" }>();
  const [editor, setEditor] = useState<TriggerEditor | null>(null);
  const [hidden, setHidden] = useState<string[]>([]);
  const [triggerError, setTriggerError] = useState("");
  const [notificationStatus, setNotificationStatus] = useState("");
  const triggerField = useRef<HTMLInputElement>(null);
  const editingId = editor?.id;
  useEffect(() => {
    if (editingId) triggerField.current?.focus();
  }, [editingId]);
  useEffect(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem("beeline:hidden:" + address) || "[]");
      if (Array.isArray(saved)) setHidden(saved.filter(id => typeof id === "string"));
    } catch { /* Hidden assets are an optional display preference. */ }
  }, [address]);
  const [assetData, setAssetData] = useState<AssetData>({});
  const [settings, setSettings] = useState<AlertSettings>();
  const [watchIssue, setWatchIssue] = useState("");
  const [saving, setSaving] = useState(false);
  const [email, setEmail] = useState("");
  const alerts = settings?.events ?? [];
  const rules = new Map(settings?.rules.map(rule => [rule.mint, rule]));
  const settingsUrl = "/api/alerts?wallet=" + address;
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [checkedBalance, setCheckedBalance] = useState(false);
  const [walletPrices, setWalletPrices] = useState<WalletPrices>();
  const [priceUnavailable, setPriceUnavailable] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    getData<Holding[]>("/api/holdings?address=" + address, controller.signal).then(values => {
      setHoldings(values);
      setCheckedBalance(true);
      setError("");
    }).catch(err => { if (!controller.signal.aborted) setError(message(err)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [address, refresh, balanceRevision]);
  useEffect(() => {
    function refreshVisible() {
      if (document.visibilityState === "visible") setRefresh(value => value + 1);
    }
    const timer = window.setInterval(refreshVisible, 30_000);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    async function updatePrices() {
      if (pending || document.visibilityState !== "visible") return;
      pending = true;
      try {
        const prices = await getData<WalletPrices>("/api/wallet-prices", controller.signal);
        if (!controller.signal.aborted) {
          setWalletPrices(prices);
          setPriceUnavailable(false);
        }
      } catch {
        if (!controller.signal.aborted) {
          setWalletPrices(undefined);
          setPriceUnavailable(true);
        }
      } finally { pending = false; }
    }
    void updatePrices();
    const timer = window.setInterval(updatePrices, 60_000);
    document.addEventListener("visibilitychange", updatePrices);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", updatePrices);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const mints = [...new Set(holdings.map(item => item.mint))];
    const metadataRequests = [];
    for (let start = 0; start < mints.length; start += 30) {
      metadataRequests.push(getData<AssetData>("/api/assets?mints=" + mints.slice(start, start + 30).join(","), controller.signal));
    }
    void Promise.allSettled(metadataRequests).then(results => {
      if (controller.signal.aborted) return;
      setAssetData(Object.assign({}, ...results.flatMap(result => result.status === "fulfilled" ? [result.value] : [])));
    });
    return () => controller.abort();
  }, [holdings]);

  useEffect(() => {
    const controller = new AbortController();
    let checking = false;
    async function refreshAlerts() {
      if (checking) return;
      checking = true;
      try {
        const data = await getData<AlertSettings>(settingsUrl, controller.signal);
        if (controller.signal.aborted) return;
        setSettings(data);
        setWatchIssue("");
        for (const item of wallet || demo ? holdings : []) {
          const key = triggerKey(address, item.id);
          let saved = "";
          try { saved = localStorage.getItem(key) || ""; } catch { break; }
          if (!saved || controller.signal.aborted) continue;
          const result = await fetch("/api/alerts", { method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
            body: JSON.stringify({ action: "save", wallet: address, mint: item.mint, symbol: item.label, mode: "below", value: saved, importLocal: true }) });
          if (result.ok) {
            try { localStorage.removeItem(key); } catch { /* Prevent duplicate updates on the server. */ }
            const next = await getData<AlertSettings>(settingsUrl, controller.signal);
            if (!controller.signal.aborted) setSettings(next);
          }
        }
      } catch {
        if (!controller.signal.aborted) setWatchIssue("Could not refresh your saved alerts. Retrying shortly.");
      } finally { checking = false; }
    }
    void refreshAlerts();
    const timer = window.setInterval(refreshAlerts, 10_000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [address, holdings, settingsUrl, wallet]);

  async function alertAction(data: Record<string, unknown>) {
    if (!wallet && !demo) throw new Error("Connect your wallet to update your alerts.");
    const response = await fetch("/api/alerts", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...data, wallet: address }) });
    if (!response.ok) throw new Error((await response.json()).error || "Could not update this alert.");
    setSettings(await getData<AlertSettings>(settingsUrl));
  }

  function setAssetHidden(id: string, hide: boolean) {
    const next = hide ? [...hidden, id] : hidden.filter(value => value !== id);
    setHidden(next);
    if (hide && editor?.id === id) setEditor(null);
    try { localStorage.setItem("beeline:hidden:" + address, JSON.stringify(next)); } catch { /* Keep the session preference. */ }
  }

  async function saveEditedTrigger(event: FormEvent) {
    event.preventDefault();
    const item = holdings.find(asset => asset.id === editor?.id);
    if (!editor || !item) return;
    setTriggerError("");
    const baseline = editor.entry.trim() || assetData[item.mint]?.price || "";
    const low = editor.price.trim();
    const high = editor.upper.trim();
    if (!low && !high) {
      setTriggerError("Enter a downside target, an upside target, or both.");
      return;
    }
    const lowerTarget = low ? threshold(editor.lowUnit === "percent" ? "drop" : "below", low, baseline) : "";
    const upperTarget = high ? threshold(editor.highUnit === "percent" ? "rise" : "above", high, baseline) : "";
    if (lowerTarget === null || upperTarget === null) {
      setTriggerError("Check the target values. Percentage alerts need a valid starting price and a drop below 100%.");
      return;
    }
    setSaving(true);
    try {
      await alertAction({ action: "save", mint: item.mint, mode: "band", value: lowerTarget, upper: upperTarget,
        sellLow: low ? Number(editor.sellLow) : 100, sellHigh: high ? Number(editor.sellHigh) : 25,
        receiveLow: low && editor.sellLow ? editor.receiveLow : "", receiveHigh: high && editor.sellHigh ? editor.receiveHigh : "", symbol: assetData[item.mint]?.symbol || item.label });
      setEditor(null);
    } catch (error) { setTriggerError(message(error)); }
    finally { setSaving(false); }
  }

  async function removeTrigger(item: Holding) {
    setSaving(true);
    try {
      await alertAction({ action: "remove", mint: item.mint });
      if (editor?.id === item.id) setEditor(null);
    } catch (error) { setWatchIssue(message(error)); }
    finally { setSaving(false); }
  }

  async function enableNotifications() {
    try {
      if (!settings?.pushKey || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        throw new Error("Browser push is unavailable on this device.");
      }
      if (await Notification.requestPermission() !== "granted") throw new Error("Permission was declined. In-app alerts are still available.");
      const registration = await navigator.serviceWorker.register("/app/beeline-push.js", { scope: "/app" });
      const ready = registration.active ? registration : await navigator.serviceWorker.ready;
      const text = settings.pushKey.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(settings.pushKey.length / 4) * 4, "=");
      const key = Uint8Array.from(atob(text), char => char.charCodeAt(0));
      const subscription = await ready.pushManager.getSubscription() || await ready.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      await alertAction({ action: "push", subscription: subscription.toJSON() });
      setNotificationStatus("Browser push is enabled.");
    } catch (error) { setNotificationStatus(message(error)); }
  }

  async function configureEmail(event: FormEvent) {
    event.preventDefault();
    try {
      await alertAction({ action: "email", email });
      setNotificationStatus("Check your email for the verification link.");
    } catch (error) { setNotificationStatus(message(error)); }
  }

  const visible = holdings.filter(item => !hidden.includes(item.id));
  const hiddenHoldings = holdings.filter(item => hidden.includes(item.id));
  const holding = visible.find(item => item.id === selected) ?? visible[0];
  useEffect(() => {
    if (!jump || holding?.id !== jump.id) return;
    const target = document.getElementById(jump.section === "exit" ? "asset-exit" : "asset-details");
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [jump, holding?.id]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const id = Number(params.get("alert"));
    if (!id || handledAlert.current === id || params.get("wallet") !== address) return;
    const alert = settings?.events.find(event => event.id === id);
    const item = alert && holdings.find(asset => asset.mint === alert.mint);
    if (!alert || !item) return;
    handledAlert.current = id;
    setHidden(list => list.filter(value => value !== item.id));
    setSelected(item.id);
    setJump({ id: item.id, section: alert.sell_percent ? "exit" : "asset" });
    setSellReview({ id: item.id, alert, revision: id });
  }, [address, holdings, settings]);

  function openAlertAsset(mint: string, section: "asset" | "exit", alert?: AlertEvent) {
    const item = holdings.find(asset => asset.mint === mint);
    if (!item) return;
    if (hidden.includes(item.id)) setAssetHidden(item.id, false);
    setSelected(item.id);
    if (alert) setSellReview(previous => ({ id: item.id, alert, revision: (previous?.revision ?? 0) + 1 }));
    setJump({ id: item.id, section });
  }

  const destinations = [...new Map<string, SwapAsset>([
    ...holdings.map(item => [item.mint, { ...item, label: assetData[item.mint]?.symbol || item.label }] as const),
    ...exitAssets.map(asset => [asset.mint, asset] as const),
  ]).values()].sort((a, b) => Number(b.mint === USDC) - Number(a.mint === USDC));
  const solBalance = holdings.find(item => item.id === "native")?.raw ?? "0";
  const usdcBalance = holdings.find(item => item.mint === USDC)?.raw ?? "0";

  return (
    <>
    <section className="dash-wallet-balance" aria-labelledby="wallet-balance-heading" aria-busy={loading}>
      <div>
        <p>{wallet ? label + " connected" : "Viewing public address"} · {demo ? "Solana Devnet" : "Solana Mainnet"}</p>
        <p className="dash-address" title={address}>{address.slice(0, 6)}…{address.slice(-6)}</p>
      </div>
      <div className="dash-balance-values">
        <h2 id="wallet-balance-heading">Your balance</h2>
        <ul>
          {([
            { symbol: "SOL", raw: solBalance, decimals: 9 },
            { symbol: "USDC", raw: usdcBalance, decimals: 6 },
          ] as const).map(({ symbol, raw, decimals }) => {
            const price = walletPrices?.[symbol];
            return <li key={symbol}>
              <strong>{checkedBalance ? displayAmount(raw, decimals) + " " + symbol : symbol + " —"}</strong>
              <span>{price != null ? nairaPrice.format(price) + " per " + symbol : priceUnavailable || walletPrices ? "Naira price unavailable" : "Loading naira price…"}</span>
            </li>;
          })}
        </ul>
        <p className="dash-balance-source">Market prices from CoinGecko</p>
        {error && <p className="dash-balance-status" role="status">{checkedBalance ? "Showing the last available balances." : "Balance unavailable. Retrying automatically."}</p>}
      </div>
    </section>
    <div className="dash-workspace" hidden={!showWorkspace}>
      <div className="dash-intro">
        <h1>Your holdings.</h1>
        <p>Choose an asset to explore its price history, set an alert, or preview a swap.</p>
      </div>
      {receipt && <div className="dash-alert" role="status">
        <span><strong>Sale confirmed.</strong> {receipt.received
          ? "Received " + displayAmount(receipt.received, receipt.decimals) + " " + receipt.label
          : "Received amount unavailable here. Check the transaction."}</span>
        {receipt.signature && <a href={"https://explorer.solana.com/tx/" + receipt.signature} target="_blank" rel="noreferrer">View transaction</a>}
        {wallet && receipt.mint === USDC && <button type="button" className="dash-button dash-primary" onClick={onCashOut}>Cash out to naira</button>}
      </div>}
      {alerts.length > 0 && <div className="dash-trigger-alerts" role="log" aria-label="Triggered price alerts">
        {alerts.map(alert => <div className="dash-alert" key={alert.id}>
          <BellRing size={18} aria-hidden />
          <span><strong>{alert.message}</strong> <time>{new Date(alert.observed_at).toLocaleString()}</time></span>
          {holdings.some(item => item.mint === alert.mint) ? <div className="dash-alert-actions">
            <button className="dash-button dash-small" onClick={() => openAlertAsset(alert.mint, "asset")}>View asset</button>
            {(alert.sell_percent ?? 0) > 0 && <button className="dash-button dash-small dash-primary" onClick={() => openAlertAsset(alert.mint, "exit", alert)}>{demo ? "Review simulated exit" : "Review sale"}</button>}
          </div> : !loading && <span>Asset no longer in current holdings.</span>}
        </div>)}
      </div>}
      {watchIssue && <p role="status">{watchIssue}</p>}
      {settings && !settings.online && <p role="status">Price monitor is offline. Saved alerts will resume when it is running.</p>}
      <section className="dash-holdings" aria-label="Choose a holding">
        {visible.length > 0 && <div className="dash-table-wrap" role="region" aria-label="Holdings table" tabIndex={0}>
          <table className="dash-table">
            <thead><tr><th scope="col">Token</th><th scope="col">Holding</th><th scope="col">Current price</th><th scope="col">Actions</th></tr></thead>
            <tbody>
              {visible.map(item => {
                const data = assetData[item.mint];
                const symbol = data?.symbol || item.label;
                const rule = rules.get(item.mint);
                const editing = editor?.id === item.id;
                return <Fragment key={item.id}>
                  <tr className={holding?.id === item.id ? "dash-row-selected" : undefined}>
                    <th scope="row">
                      <button className="dash-token-link" type="button" aria-pressed={holding?.id === item.id}
                        aria-label={"View " + symbol + " price history"} onClick={() => setSelected(item.id)}>{symbol} <ArrowRight size={14} aria-hidden /></button>
                    </th>
                    <td>{displayAmount(item.raw, item.decimals)}</td>
                    <td>{data?.price ? formatUsd(data.price) : "—"}</td>
                    <td>
                      <div className="dash-row-actions">
                        <button type="button" className="dash-button dash-small dash-trigger-action" aria-expanded={editing}
                          aria-label={(rule ? "Edit trigger for " : "Set trigger for ") + symbol}
                          disabled={saving || (!wallet && !demo)} onClick={() => { setTriggerError(""); setEditor(editing ? null : editTrigger(item.id, item.mint, rule)); }}>
                          <BellRing size={14} aria-hidden /> {rule ? "Edit trigger" : "Set trigger"}
                        </button>
                        {rule && <button type="button" className="dash-button dash-small dash-remove-action"
                          aria-label={"Remove trigger for " + symbol} disabled={saving} onClick={() => void removeTrigger(item)}>Remove trigger</button>}
                        <button type="button" className="dash-button dash-small dash-hide-action"
                          aria-label={"Hide " + symbol} onClick={() => setAssetHidden(item.id, true)}>Hide</button>
                      </div>
                      {rule && <span className="dash-rule-status">{rule.mode === "band" ? [rule.target && "At or below " + formatUsd(rule.target), rule.upper && "At or above " + formatUsd(rule.upper)].filter(Boolean).join(" · ") : <>{rule.mode === "above" || rule.mode === "rise" ? "At or above " : "At or below "}{formatUsd(rule.target)}{rule.baseline ? " · From " + formatUsd(rule.baseline) : ""}</>}</span>}
                    </td>
                  </tr>
                  {editing && editor && <tr className="dash-row-editor">
                    <td colSpan={4}>
                      <form className="dash-trigger-editor" onSubmit={saveEditedTrigger}>
                        <div>
                          <h3>Price alerts for {symbol}</h3>
                          <p>Enter either target or both. CoinGecko checks each saved target and alerts you when the price reaches it.</p>
                          {data?.price && <p><strong>{formatUsd(data.price)}</strong> current CoinGecko price</p>}
                        </div>
                        <div className="dash-trigger-grid">
                          {(["lower", "upper"] as const).map(side => {
                            const lower = side === "lower";
                            const field = lower ? "price" : "upper";
                            const unitField = lower ? "lowUnit" : "highUnit";
                            const sellField = lower ? "sellLow" : "sellHigh";
                            const receiveField = lower ? "receiveLow" : "receiveHigh";
                            const unit = editor[unitField];
                            const target = editor[field].trim() && unit === "percent"
                              ? threshold(lower ? "drop" : "rise", editor[field].trim(), editor.entry.trim() || data?.price || "") : null;
                            return <fieldset key={side} className={"dash-target dash-target-" + side}>
                              <legend>{lower ? "When price drops" : "When price rises"}</legend>
                              <p>{lower ? "Get a heads-up when the price falls to your floor or lower." : "Get a heads-up when the price reaches your upside target or higher."}</p>
                              <div className="dash-target-inputs">
                                <label>Measure by
                                  <select value={unit} onChange={event => {
                                    setTriggerError("");
                                    setEditor({ ...editor, [unitField]: event.target.value as TargetUnit, [field]: "" });
                                  }}>
                                    <option value="usd">Price in USD</option>
                                    <option value="percent">{lower ? "Percentage drop" : "Percentage rise"}</option>
                                  </select>
                                </label>
                                <label>{lower ? "Downside target" : "Upside target"} {unit === "usd" ? "(USD)" : "(%)"}
                                  <input ref={lower ? triggerField : undefined} inputMode="decimal" placeholder="Optional" value={editor[field]}
                                    onChange={event => { setTriggerError(""); setEditor({ ...editor, [field]: event.target.value }); }} />
                                </label>
                              </div>
                              {target && <p>Alert at {formatUsd(target)}</p>}
                              {editor[field].trim() && <div className="dash-target-inputs">
                                <label>When this target hits
                                  <select value={editor[sellField] === 0 ? "notify" : "review"} onChange={event => setEditor({ ...editor, [sellField]: event.target.value === "notify" ? 0 : lower ? 100 : 25 })}>
                                    <option value="notify">Notify me</option>
                                    <option value="review">{demo ? "Notify and offer a simulated exit" : "Notify and prepare a sale review"}</option>
                                  </select>
                                </label>
                                {editor[sellField] !== 0 && <>
                                  <label>Share of balance to sell (%)
                                    <input type="number" min={1} max={100} required value={editor[sellField]}
                                      onChange={event => setEditor({ ...editor, [sellField]: event.target.value === "" ? "" : event.target.valueAsNumber })} />
                                  </label>
                                  <label>Receive
                                    <select value={editor[receiveField]} onChange={event => setEditor({ ...editor, [receiveField]: event.target.value })}>
                                      {exitAssets.filter(asset => asset.mint !== item.mint).map(asset => <option key={asset.mint} value={asset.mint}>{asset.label}</option>)}
                                    </select>
                                  </label>
                                </>}
                              </div>}
                            </fieldset>;
                          })}
                        </div>
                        {(editor.lowUnit === "percent" || editor.highUnit === "percent") && <label className="dash-trigger-entry">Starting price (USD)
                          <input inputMode="decimal" placeholder={data?.price ? data.price : "Enter your entry price"} value={editor.entry}
                            onChange={event => { setTriggerError(""); setEditor({ ...editor, entry: event.target.value }); }} />
                          <small>Leave blank to use the displayed CoinGecko price. Beeline saves fixed USD targets when you save.</small>
                        </label>}
                        {triggerError && <p className="dash-error" role="alert">{triggerError}</p>}
                        <div className="dash-row-actions">
                          <button className="dash-button dash-primary" disabled={saving}>{saving ? "Saving…" : "Save price alerts"}</button>
                          <button type="button" className="dash-button" onClick={() => setEditor(null)}>Cancel</button>
                        </div>
                      </form>
                      {editor.lowUnit === "usd" && editor.highUnit === "usd" && <NairaTargets key={item.id} onApply={(price, upper) => {
                        setTriggerError("");
                        setEditor({ ...editor, price, upper });
                      }} />}
                    </td>
                  </tr>}
                </Fragment>;
              })}
            </tbody>
          </table>
        </div>}
        {hiddenHoldings.length > 0 && <details className="dash-disclosure dash-hidden">
          <summary>Hidden assets ({hiddenHoldings.length}) <ChevronDown size={16} aria-hidden /></summary>
          {hiddenHoldings.map(item => <button type="button" key={item.id} className="dash-button dash-small"
            onClick={() => setAssetHidden(item.id, false)}>Show {assetData[item.mint]?.symbol || item.label}</button>)}
        </details>}
        {loading && <p role="status">Loading holdings…</p>}
        {error && <p className="dash-error" role="alert">{error}</p>}
        {!holding && !loading && !error && <p>{hiddenHoldings.length ? "All holdings are hidden." : "No supported holdings found in this wallet."}</p>}
      </section>
      {holding && <Position key={holding.id + ":" + (sellReview?.id === holding.id ? sellReview.revision : "")} alert={sellReview?.id === holding.id ? sellReview.alert : undefined} holding={holding} address={address} wallet={wallet} onSwap={result => { setReceipt(result); setLoading(true); setRefresh(n => n + 1); }} destinations={destinations.filter(token => token.mint !== holding.mint)} assetLabel={assetData[holding.mint]?.symbol} />}
      <details className="dash-disclosure dash-support">
        <summary><BellRing size={18} aria-hidden /> Alert delivery <ChevronDown size={16} aria-hidden /></summary>
        <p>Beeline checks saved triggers on the server. Triggered alerts also appear here.</p>
        {settings?.pushKey && <button type="button" className="dash-button dash-small" onClick={enableNotifications}>{settings.push ? "Refresh browser push" : "Enable browser push"}</button>}
        {settings?.emailAvailable && <form className="dash-form" onSubmit={configureEmail}>
          <label>Fallback email<input type="email" value={email} onChange={event => setEmail(event.target.value)} placeholder={settings.email || "you@example.com"} required /></label>
          <button className="dash-button dash-small">Send verification link</button>
        </form>}
        {settings && !settings.pushKey && !settings.emailAvailable && <p>This deployment currently delivers alerts to the in-app feed.</p>}
        {notificationStatus && <p role="status">{notificationStatus}</p>}
      </details>
      <details className="dash-disclosure dash-wallet">
        <summary>Wallet details · {label} <ChevronDown size={16} aria-hidden /></summary>
        <p className="dash-address">{address}</p>
      </details>
    </div>
    </>
  );
}

function NairaTargets({ onApply }: { onApply: (lower: string, upper: string) => void }) {
  const [cost, setCost] = useState("");
  const [entry, setEntry] = useState("");
  const [lower, setLower] = useState("");
  const [upper, setUpper] = useState("");
  const [status, setStatus] = useState("");
  function calculate(event: FormEvent) {
    event.preventDefault();
    const floor = lower.trim() && priceForPositionTarget(lower.trim(), cost.trim(), entry.trim());
    const ceiling = upper.trim() && priceForPositionTarget(upper.trim(), cost.trim(), entry.trim());
    if ((!floor && !ceiling) || (lower.trim() && !floor) || (upper.trim() && !ceiling)) {
      setStatus("Enter your original cost, USD entry price, and at least one valid naira target.");
      return;
    }
    setStatus("USD targets added above. Review and save your trigger.");
    onApply(floor || "", ceiling || "");
  }
  return <details className="dash-disclosure">
    <summary>Calculate from a naira holding target</summary>
    <p>Uses the position size and exchange rate implied by your original purchase. The saved alert tracks the resulting USD token price. Your actual naira payout may differ.</p>
    <form className="dash-form" onSubmit={calculate}>
      <label>Original cost (NGN)<input inputMode="decimal" required value={cost} onChange={event => setCost(event.target.value)} /></label>
      <label>Entry price per token (USD)<input inputMode="decimal" required value={entry} onChange={event => setEntry(event.target.value)} /></label>
      <label>Lower holding value (NGN)<input inputMode="decimal" value={lower} onChange={event => setLower(event.target.value)} /></label>
      <label>Upper holding value (NGN)<input inputMode="decimal" value={upper} onChange={event => setUpper(event.target.value)} /></label>
      <button className="dash-button">Use these targets</button>
    </form>
    {status && <p role="status">{status}</p>}
  </details>;
}

function triggerKey(address: string, id: string) {
  return "beeline:watch:" + address + ":" + id;
}

type SaleReceipt = SwapAsset & { signature?: string; received?: string };

function Position({ holding, destinations, assetLabel, address, wallet, onSwap, alert }: {
  holding: Holding; destinations: SwapAsset[]; assetLabel?: string; address: string; wallet: Wallet | null; onSwap: (result: SaleReceipt) => void; alert?: AlertEvent;
}) {
  const initialPercent = alert?.sell_percent ?? 0;
  const [amount, setAmount] = useState(() => initialPercent
    ? displayAmount(String(BigInt(holding.raw) * BigInt(initialPercent) / 100n), holding.decimals)
    : "");
  const [destinationMint, setDestinationMint] = useState(() => alert?.receive_mint || destinations[0].mint);
  const destination = destinations.find(token => token.mint === destinationMint) ?? destinations[0];
  const [market, setMarket] = useState<Market | null>(null);
  const [marketError, setMarketError] = useState("");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteError, setQuoteError] = useState("");
  const [simulated, setSimulated] = useState<{ sold: bigint; output: bigint }>();
  const [quoting, setQuoting] = useState(false);
  const [swapBusy, setSwapBusy] = useState(false);
  const [quotedAmount, setQuotedAmount] = useState("");
  const [quotedOutputMint, setQuotedOutputMint] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  useEffect(() => {
    const controller = new AbortController();
    let fetching = false;
    async function refresh() {
      if (fetching || document.visibilityState !== "visible") return;
      fetching = true;
      try {
        const snapshot = await getData<Market>("/api/market?mint=" + holding.mint, controller.signal);
        if (!controller.signal.aborted) { setMarket(snapshot); setMarketError(""); }
      } catch (err) {
        if (!controller.signal.aborted) setMarketError(message(err));
      } finally { fetching = false; }
    }
    void refresh();
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);
    return () => { controller.abort(); window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [holding.mint]);

  const balance = BigInt(holding.raw);
  const sellQuantity = rawAmount(amount.trim(), holding.decimals);

  function changeSellAmount(value: string) {
    request.current?.abort();
    setAmount(value);
    setSimulated(undefined);
    setQuote(null);
    setQuoteError("");
    setQuoting(false);
  }

  async function preview(event: FormEvent) {
    event.preventDefault();
    const quantity = sellQuantity;
    if (quantity === null || quantity <= 0n || quantity > balance) {
      setQuoteError("Enter an amount within your balance and the token’s precision.");
      return;
    }
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setQuoting(true);
    setQuote(null);
    setQuoteError("");
    try {
      if (demo) {
        setSimulated(undefined);
        const prices = await getData<AssetData>("/api/assets?mints=" + holding.mint + "," + destination.mint, controller.signal);
        const proceeds = referenceProceeds(quantity, holding.decimals, prices[holding.mint]?.price || "", destination.decimals, prices[destination.mint]?.price || "");
        if (proceeds === null || proceeds <= 0n) throw new Error("CoinGecko reference prices are unavailable for this amount.");
        if (!controller.signal.aborted) setSimulated({ sold: quantity, output: proceeds });
        return;
      }
      const result = await getData<Quote>("/api/quote?mint=" + holding.mint + "&amount=" + quantity + "&outputMint=" + destination.mint, controller.signal);
      if (!controller.signal.aborted) { setQuote(result); setQuotedAmount(String(quantity)); setQuotedOutputMint(destination.mint); }
    } catch (err) {
      if (!controller.signal.aborted) setQuoteError(message(err));
    } finally { if (!controller.signal.aborted) setQuoting(false); }
  }

  const swap = "https://jup.ag/swap?sell=" + holding.mint + "&buy=" + destination.mint;

  const symbol = assetLabel || market?.symbol || holding.label;
  return (
    <>
      <div id="asset-details" tabIndex={-1} aria-label={symbol + " price history"}>
      <PriceChart mint={holding.mint} pool={market?.chartPool?.address} poolName={market?.chartPool?.name} symbol={symbol}
        problem={marketError || (market && !market.chartPool ? "No CoinGecko pool is available for this asset." : "")} />
      </div>
      <section id="asset-exit" tabIndex={-1} className="dash-card dash-preview" aria-label="Preview an exit">
        <div className="dash-preview-heading">
          <div>
            <h2>{demo ? "Review simulated exit" : "Review sale"}</h2>
            <p>{initialPercent ? "Your alert suggested selling " + initialPercent + "% of your current balance." : "Choose how much " + symbol + " to sell."}</p>
          </div>
          <span className="dash-token">{symbol} <ArrowRight size={15} aria-hidden /> {destination.label}</span>
        </div>
        <form className="dash-form dash-exit-form" onSubmit={preview}>
          <div className="dash-exit-amount">
            <label>Amount to sell
              <span className="dash-amount-box">
                <input value={amount} disabled={swapBusy} inputMode="decimal" placeholder="0.00"
                  aria-describedby="sell-balance" onChange={event => changeSellAmount(event.target.value)} required />
                <span id="sell-balance" className="dash-sell-balance">
                  <span>Balance</span>
                  <strong>{displayAmount(holding.raw, holding.decimals)} {symbol}</strong>
                </span>
              </span>
            </label>
            <div className="dash-amount-presets" role="group" aria-label="Percentage of balance to sell">
              {[45, 50, 75, 100].map(percent => {
                const quantity = balance * BigInt(percent) / 100n;
                return <button type="button" className="dash-button dash-amount-preset" key={percent}
                  disabled={swapBusy || quantity === 0n} aria-pressed={sellQuantity === quantity}
                  onClick={() => changeSellAmount(displayAmount(String(quantity), holding.decimals))}>{percent}%</button>;
              })}
            </div>
          </div>
          <label>Receive<select value={destination.mint} disabled={swapBusy} onChange={event => {
            request.current?.abort(); setDestinationMint(event.target.value); setQuote(null); setSimulated(undefined); setQuoteError(""); setQuoting(false);
          }}>
            {destinations.map(token => <option key={token.mint} value={token.mint}>{token.label}</option>)}
          </select></label>
          <button className="dash-button dash-primary" disabled={quoting || swapBusy}>
            {quoting ? "Checking prices…" : demo ? "Simulate swap" : "Get quote"} <ArrowRight size={17} aria-hidden />
          </button>
        </form>
        <div className="dash-sale-comparison">
          {alert && <div>
            <h3>CoinGecko alert price</h3>
            <strong>{alert.observed_price ? formatUsd(alert.observed_price) + " per " + symbol : "Unavailable for this alert"}</strong>
            <p><time dateTime={new Date(alert.observed_at).toISOString()}>{new Date(alert.observed_at).toLocaleString()}</time></p>
          </div>}
          <div>
            <h3>{demo ? "Simulated swap" : "Jupiter sale quote"}</h3>
            {demo && <p>Uses CoinGecko reference prices before fees and slippage. Your wallet balance stays unchanged.</p>}
            {simulated && <div role="status">
              <p>Would swap <strong>{displayAmount(String(simulated.sold), holding.decimals)} {symbol}</strong></p>
              <p>Estimated output <strong>{displayAmount(String(simulated.output), destination.decimals)} {destination.label}</strong></p>
              <p>Would keep <strong>{displayAmount(String(balance > simulated.sold ? balance - simulated.sold : 0n), holding.decimals)} {symbol}</strong></p>
            </div>}
            {quoteError && <p className="dash-error" role="alert">{quoteError}</p>}
            {!demo && !quote && !quoteError && <p>{quoting ? "Checking available routes…" : "Get a quote for the amount you want to sell."}</p>}
            {quote && quotedOutputMint === destination.mint && <div className="dash-result">
          <div role="status">
            <p>Estimated proceeds</p>
            <strong>{displayAmount(quote.output, destination.decimals)} {destination.label}</strong>
            <p>For {displayAmount(quotedAmount, holding.decimals)} {symbol}</p>
            <p>Minimum received <strong>{quote.minimum != null ? displayAmount(quote.minimum, destination.decimals) + " " + destination.label : "Unavailable"}</strong></p>
            <p>Price impact <strong>{quote.priceImpact != null ? new Intl.NumberFormat(undefined, { maximumSignificantDigits: 4 }).format(quote.priceImpact) + "%" : "Unavailable"}</strong></p>
            <p>Quoted at {new Date(quote.checkedAt).toLocaleTimeString()}</p>
          </div>
          <div>
            <a className="dash-button" href={swap} target="_blank" rel="noreferrer">Review in Jupiter <ArrowUpRight size={16} aria-hidden /></a>
            {!wallet && <p>Connect the wallet holding this token to approve a swap from Beeline.</p>}
          </div>
        </div>}
          </div>
        </div>
        {!demo && quote && quotedOutputMint === destination.mint && wallet && <SwapApproval key={quote.checkedAt}
          wallet={wallet} address={address} inputMint={holding.mint} outputMint={destination.mint} amount={quotedAmount}
          inputLabel={symbol} inputDecimals={holding.decimals} outputLabel={destination.label} outputDecimals={destination.decimals}
          setBusy={setSwapBusy} onConfirmed={result => onSwap({ ...destination, ...result })} />}
      </section>
      <details className="dash-disclosure dash-support">
        <summary><Droplets size={18} aria-hidden /> Market and liquidity <ChevronDown size={16} aria-hidden /></summary>
        {marketError && <p role="status">{marketError} {!demo && "You can still get a Jupiter quote."}</p>}
        {market && !marketError && <p>{market.price ? "$" + market.price : "Reference price unavailable"} · CoinGecko · {new Date(market.checkedAt).toLocaleTimeString()}</p>}
        {!market && !marketError && <p role="status">Checking market data…</p>}
        {market && !marketError && market.pools.length > 0 && <ul className="dash-pools">
          {market.pools.map((pool, index) => <li key={index}>{pool.name} · ${new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(Number(pool.reserves))} reserves</li>)}
        </ul>}
        <p className="dash-address">Token address · {holding.mint}</p>
      </details>
    </>
  );
}

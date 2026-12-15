import type { Metadata } from "next";
import { headers } from "next/headers";
import { Dashboard } from "@/components/Dashboard";
import { SiteHeader } from "@/components/SiteHeader";
import Link from "next/link";
import { ArrowRight, Ban, BellRing, Check, Droplets, Github, ShieldCheck } from "lucide-react";
import { BeeMark } from "@/components/BeeMark";
import { Honeycomb } from "@/components/landing/Honeycomb";
import "./landing.css";

const REPO_URL = "https://github.com/dev-doji/beeline-relay";

export const metadata: Metadata = {
  title: "Beeline: preview your Solana exit before you need it",
  description:
    "Monitor your Solana holdings with CoinGecko price alerts and preview size-specific USDC quotes from Jupiter.",
};

const checks = [
  { icon: <BellRing size={20} />, title: "Quote for your size", line: "A price alert says SOL crossed a level. Beeline asks what selling your amount would return." },
  { icon: <Droplets size={20} />, title: "Pool reserves", line: "See the largest tracked pools next to the quote, and when their reserves fall." },
  { icon: <ShieldCheck size={20} />, title: "A price you choose", line: "Set your own USD price alert and review a fresh quote when it is reached." },
];

const states = [
  { name: "Price alert reached", ok: true, line: "When the market price reaches your threshold, Beeline shows an alert for that holding." },
  { name: "Quote unavailable", ok: false, line: "A thin market may have no route for your selected sell amount." },
  { name: "Market data unavailable", ok: false, line: "If a market lookup fails, Beeline shows the provider error." },
];

const status = [
  { name: "Wallet holdings", state: "Available", note: "Connect a Solana wallet or watch a public address." },
  { name: "Market monitoring and exit quotes", state: "Available", note: "Set in-app price alerts and request a USDC quote for your amount." },
  { name: "Real stop-loss orders", state: "Planned", note: "Wallet-authorized automation through Jupiter Trigger V2." },
];

export default async function Home() {
  if (process.env.NEXT_PUBLIC_BEELINE_DEVNET === "true" || (await headers()).get("host")?.split(":")[0] === "app.usebeeline.xyz") return <Dashboard />;
  return (
    <>
    <SiteHeader />
    <div className="lp">
      {/* ---------- Hero ---------- */}
      <section className="lp-wrap lp-hero">
        <div className="lp-hero-text">
          <p className="cap rise">
            stop-loss preview
            <br />
            for Solana
          </p>
          <h1 className="rise" style={{ animationDelay: "80ms" }}>
            <span className="line">Know your</span>
            <span className="line">
              <mark>exit.</mark>
            </span>
            <span className="line l-ghost">Before you need it.</span>
          </h1>
          <p className="rise" style={{ animationDelay: "140ms", maxWidth: 460 }}>
            Preview how much USDC your position could fetch, check liquidity, and set a price alert for when you want to act.
          </p>
          <div className="lp-cta rise" style={{ animationDelay: "200ms" }}>
            <Link href="/app" className="pbtn dark">
              Open app <ArrowRight size={17} aria-hidden />
            </Link>
            <a href="#how" className="pbtn">
              How it works
            </a>
          </div>
          <p className="mono rise" style={{ animationDelay: "260ms", marginTop: 18, color: "var(--muted)" }}>
            Solana mainnet · wallet connection or public address
          </p>
        </div>

        <div className="lp-collage" aria-label="Illustration of the exit monitoring workflow">
          <div className="tile t-chat pop" style={{ animationDelay: "150ms" }}>
            <span className="cap">wallet position</span>
            <p>Choose a Solana holding and enter the amount you want to sell.</p>
          </div>

          <div className="tile t-art pop" style={{ animationDelay: "250ms" }}>
            <Honeycomb />
            <span className="art-word">exit</span>
          </div>

          <div className="tile t-review pop" style={{ animationDelay: "350ms" }}>
            <span className="cap">exit quote</span>
            <span className="l-stamp">USDC</span>
            <span className="cap dim">quoted for your size</span>
          </div>

          <Link href="/app" className="tile t-block pop" style={{ animationDelay: "450ms" }}>
            <span className="l-bigic" aria-hidden>
              <Ban size={20} />
            </span>
            <div>
              <b>Review your exit</b>
              <span className="mono">open your wallet dashboard →</span>
            </div>
          </Link>
        </div>
      </section>

      {/* ---------- Why ---------- */}
      <section className="lp-wrap lp-sec" id="features">
        <div className="sec-head">
          <h2>
            A price alert
            <br />
            <span className="l-ghost">is half the story.</span>
          </h2>
          <p className="cap">check the price and see what your sale could fetch.</p>
        </div>
        <div className="bento">
          {checks.map((c, i) => (
            <div className={`bcard b${i === 0 ? 0 : i + 1}`} key={c.title}>
              <div className="bcard-top">
                <span className="l-ic" aria-hidden>
                  {c.icon}
                </span>
                <span className="num">0{i + 1}</span>
              </div>
              <h3>{c.title}</h3>
              <p>{c.line}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ---------- How it works ---------- */}
      <section className="lp-wrap lp-sec" id="how">
        <div className="sec-head">
          <h2>
            Preview.
            <br />
            <span className="l-ghost">Then decide.</span>
          </h2>
        </div>
        <ol className="steps">
          <li>
            <span className="snum">1</span>
            <h3>Preview your exit</h3>
            <p>Pick a holding and an amount. See the expected USDC, market price and quote time.</p>
          </li>
          <li>
            <span className="snum">2</span>
            <h3>Set your rule</h3>
            <p>Save a USD price alert for the holding you want to monitor.</p>
          </li>
          <li>
            <span className="snum">3</span>
            <h3>Review the swap</h3>
            <p>When the price reaches your alert, review the trade in Jupiter and approve it there if you choose.</p>
          </li>
        </ol>
      </section>

      {/* ---------- Outcomes ---------- */}
      <section className="lp-wrap lp-sec">
        <div className="sec-head">
          <h2>
            Alert raised
            <br />
            <span className="l-ghost">Review the quote.</span>
          </h2>
          <p className="cap">check the price, amount and available route before you approve a swap.</p>
        </div>
        <div className="proofs">
          {states.map((s) => (
            <div key={s.name} className={`pcard ${s.ok ? "ok" : "bad"}`}>
              <span className="pstate">
                {s.ok ? <Check size={14} aria-hidden /> : <Ban size={14} aria-hidden />} Market check
              </span>
              <b>{s.name}</b>
              <p className="pnote">{s.line}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ---------- Status ---------- */}
      <section className="lp-wrap lp-sec">
        <div className="sec-head">
          <h2>
            What works
            <br />
            <span className="l-ghost">today.</span>
          </h2>
          <p className="cap">wallet access, market data and quotes are available in the app.</p>
        </div>
        <div className="proofs">
          {status.map((s) => (
            <div key={s.name} className="pcard">
              <span className="pstate">{s.state}</span>
              <b>{s.name}</b>
              <p className="pnote">{s.note}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ---------- CTA ---------- */}
      <section className="lp-wrap">
        <div className="lp-band">
          <div className="band-comb">
            <Honeycomb />
          </div>
          <h2>
            See the exit.
            <br />
            <span>Then decide.</span>
          </h2>
          <div className="lp-cta">
            <Link href="/app" className="pbtn honey">
              Open app <ArrowRight size={17} aria-hidden />
            </Link>
            <a href={REPO_URL} className="pbtn ghost-btn" target="_blank" rel="noreferrer">
              <Github size={17} aria-hidden /> Source
            </a>
          </div>
        </div>
      </section>

      <footer className="lp-wrap lp-foot">
        <span>
          <BeeMark size={16} /> Beeline
        </span>
        <span>Solana mainnet · CoinGecko market data · Jupiter quotes</span>
      </footer>
    </div>
    </>
  );
}

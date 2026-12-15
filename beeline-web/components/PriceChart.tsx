"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { chartRanges, formatUsd, type Candle, type ChartRange } from "@/lib/market";

const left = 12;
const right = 612;
const top = 12;
const bottom = 218;

export function PriceChart({ mint, pool, poolName, problem, symbol }: {
  mint: string; pool?: string; poolName?: string; problem: string; symbol: string;
}) {
  const [range, setRange] = useState<ChartRange>("1M");
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; candles: Candle[]; partial: boolean; error?: string }>();
  const [active, setActive] = useState<number>();
  const id = useId();
  const key = [mint, pool, range, attempt].join(":");
  const candles = useMemo(() => result?.key === key ? result.candles : [], [key, result]);

  useEffect(() => {
    if (!pool) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ mint, pool, range });
    fetch("/api/history?" + params, { signal: controller.signal })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not load price history.");
        if (!controller.signal.aborted) setResult({ key, candles: data.candles, partial: data.partial });
      })
      .catch(error => {
        if (!controller.signal.aborted) setResult({ key, candles: [], partial: false, error: error.message });
      });
    return () => controller.abort();
  }, [key, mint, pool, range]);

  const current = result?.key === key ? result : undefined;
  const first = candles[0];
  const last = candles.at(-1);
  const chosen = candles[active ?? candles.length - 1] ?? last;
  const min = candles.reduce((value, candle) => Math.min(value, candle.low), Infinity);
  const max = candles.reduce((value, candle) => Math.max(value, candle.high), -Infinity);
  const buffer = (max - min || max * 0.01) * 0.08;
  const y = (price: number) => bottom - (price - min + buffer) / (max - min + buffer * 2) * (bottom - top);
  const span = first && last ? Math.max(last.time - first.time, chartRanges[range].step) : 1;
  const x = (time: number) => first ? left + 4 + (time - first.time) / span * (right - left - 8) : left;
  const width = Math.min(8, Math.max(1, chartRanges[range].step / span * (right - left) * 0.62));
  const date = (time: number) => new Intl.DateTimeFormat(undefined, range === "1H" || range === "2H"
    ? { hour: "numeric", minute: "2-digit" } : { month: "short", day: "numeric", year: range === "1Y" ? "numeric" : undefined }).format(time * 1000);
  return (
    <section className="dash-card dash-chart" aria-labelledby={id}>
      <div className="dash-preview-heading">
        <div><h2 id={id}>{symbol} price history</h2><p>{poolName ? poolName + " · CoinGecko · USD" : "CoinGecko · USD"}</p></div>
        <div className="dash-ranges" role="group" aria-label="Chart time range">
          {(Object.keys(chartRanges) as ChartRange[]).map(value =>
            <button key={value} type="button" aria-pressed={value === range} onClick={() => { setRange(value); setActive(undefined); }}>{value}</button>)}
        </div>
      </div>
      {chosen && first && last ? (
        <>
          <p className="dash-candle" aria-live={active === undefined ? "polite" : "off"}>
            <strong>{formatUsd(chosen.close)}</strong> close · {date(chosen.time)}
            <span>Open {formatUsd(chosen.open)} · High {formatUsd(chosen.high)} · Low {formatUsd(chosen.low)}</span>
          </p>
          <svg viewBox="0 0 748 246" className="dash-chart-plot" role="img" aria-label={symbol + " candlestick chart for " + range}
            onPointerMove={event => {
              const bounds = event.currentTarget.getBoundingClientRect();
              const at = (event.clientX - bounds.left) / bounds.width * 748;
              const target = first.time + (at - left - 4) / (right - left - 8) * span;
              let nearest = 0;
              candles.forEach((candle, index) => {
                if (Math.abs(candle.time - target) < Math.abs(candles[nearest].time - target)) nearest = index;
              });
              setActive(nearest);
            }}
            onPointerLeave={() => setActive(undefined)}>
            {[max, (max + min) / 2, min].map((value, index) => <g key={index}>
              <line x1={left} x2={right} y1={y(value)} y2={y(value)} className="dash-chart-grid" />
              {index === 0 || min !== max ? <text x={right + 8} y={y(value) + 4}>{formatUsd(value)}</text> : null}
            </g>)}
            {candles.map(candle => <g key={candle.time} className={candle.close >= candle.open ? "dash-candle-up" : "dash-candle-down"}>
              <line x1={x(candle.time)} x2={x(candle.time)} y1={y(candle.high)} y2={y(candle.low)} />
              <rect x={x(candle.time) - width / 2} y={Math.min(y(candle.open), y(candle.close))} width={width}
                height={Math.max(1, Math.abs(y(candle.open) - y(candle.close)))} />
            </g>)}
            {active !== undefined && <line x1={x(chosen.time)} x2={x(chosen.time)} y1={top} y2={bottom} className="dash-crosshair" />}
            <text x={left} y={240}>{date(first.time)}</text>
            {last !== first && <text x={right} y={240} textAnchor="end">{date(last.time)}</text>}
          </svg>
          {candles.length > 1 && <label className="dash-chart-scrub">Explore candles
            <input aria-label="Chart candle" aria-valuetext={date(chosen.time) + " close " + formatUsd(chosen.close)}
              type="range" min={0} max={candles.length - 1} value={active ?? candles.length - 1} onChange={e => setActive(Number(e.target.value))} />
          </label>}
          {current?.partial && <p>Showing available history for this pool and CoinGecko plan.</p>}
        </>
      ) : (
        <div className="dash-chart-empty" role="status">
          <p>{current?.error || problem || (current ? "No candles were recorded in this range." : "Loading price history…")}</p>
          {current?.error && <button className="dash-button dash-small" onClick={() => setAttempt(n => n + 1)}>Retry chart</button>}
        </div>
      )}
    </section>
  );
}

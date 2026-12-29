"use client";

import { useState } from "react";
import { clsx } from "clsx";
import { formatCount } from "@/lib/statistics";

export interface OutcomePoint {
  at: string;
  succeeded: number;
  failed: number;
  /** Cancelled or rejected. */
  other: number;
}

/** Height of the plot in pixels, shared by both directions. */
const PLOT = 168;

function timeLabel(at: string, bucket: "hour" | "day"): string {
  const date = new Date(at);
  return bucket === "hour"
    ? date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
    // Days are cut at UTC midnight by the backend.
    : date.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

/**
 * Runs over time: finished ones grow up from the line, failed ones down, so
 * that the direction tells them apart without the colour. Every number is in
 * the readout (hover, or arrow keys) and in the table.
 */
export function OutcomeChart({ title, series, bucket }: {
  title: string;
  series: OutcomePoint[];
  bucket: "hour" | "day";
}) {
  const [active, setActive] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const up = Math.max(0, ...series.map((p) => p.succeeded + p.other));
  const down = Math.max(0, ...series.map((p) => p.failed));
  const unit = up + down > 0 ? PLOT / (up + down) : 0;
  const total = (key: "succeeded" | "failed" | "other") => series.reduce((n, p) => n + p[key], 0);
  const point = active === null ? undefined : series[active];
  // At most seven labels under the plot, the first column always has one.
  const labelEvery = Math.max(1, Math.ceil(series.length / 7));

  function onKeyDown(e: React.KeyboardEvent) {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step || series.length === 0) return;
    e.preventDefault();
    setActive(Math.min(series.length - 1, Math.max(0, (active ?? (step > 0 ? -1 : series.length)) + step)));
  }

  return (
    <section aria-label={title} className="min-w-0 rounded-xl border border-slate-800 bg-slate-900/50 px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <h3 className="text-xs font-semibold text-slate-200">{title}</h3>
        <ul className="flex flex-wrap gap-x-3 text-[11px] text-slate-400">
          <LegendItem color="bg-emerald-500" label="Succeeded" value={total("succeeded")} />
          <LegendItem color="bg-red-500" label="Failed" value={total("failed")} />
          {total("other") > 0 && <LegendItem color="bg-slate-500" label="Cancelled or rejected" value={total("other")} />}
        </ul>
        <span className="flex-1" />
        <button type="button" onClick={() => setTable(!table)} aria-pressed={table}
          className="text-[11px] text-sky-400 hover:underline">{table ? "Show chart" : "Show table"}</button>
      </div>

      {table ? (
        <div className="mt-2 max-h-64 overflow-y-auto">
          <table className="w-full text-xs text-slate-300">
            <thead className="text-[11px] text-slate-500">
              <tr>
                <th scope="col" className="py-1 text-left font-normal">{bucket === "hour" ? "Hour" : "Day"}</th>
                <th scope="col" className="text-right font-normal">Succeeded</th>
                <th scope="col" className="text-right font-normal">Failed</th>
                <th scope="col" className="text-right font-normal">Other</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {series.map((p) => (
                <tr key={p.at} className="border-t border-slate-800/70">
                  <th scope="row" className="py-1 text-left font-normal">{timeLabel(p.at, bucket)}</th>
                  <td className="text-right">{formatCount(p.succeeded)}</td>
                  <td className="text-right">{formatCount(p.failed)}</td>
                  <td className="text-right">{formatCount(p.other)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : unit === 0 ? (
        <p className="mt-2 text-xs text-slate-500">No runs ended in this period.</p>
      ) : (
        <>
          <p aria-live="polite" className="mt-1 h-4 truncate text-[11px] text-slate-400" data-testid="outcome-readout">
            {point && (
              <>
                {timeLabel(point.at, bucket)}: <b className="text-slate-100">{formatCount(point.succeeded)}</b> succeeded,{" "}
                <b className="text-slate-100">{formatCount(point.failed)}</b> failed
                {point.other > 0 && <>, <b className="text-slate-100">{formatCount(point.other)}</b> cancelled or rejected</>}
              </>
            )}
          </p>
          <div className="mt-1 flex gap-2">
            <div aria-hidden className="relative w-8 shrink-0 text-right text-[10px] tabular-nums text-slate-500" style={{ height: PLOT }}>
              {up > 0 && <span className="absolute right-0 top-0 leading-none">{formatCount(up)}</span>}
              {down > 0 && <span className="absolute right-0 bottom-0 leading-none">{formatCount(down)}</span>}
            </div>
            <div role="group" tabIndex={0} onKeyDown={onKeyDown} onBlur={() => setActive(null)} onMouseLeave={() => setActive(null)}
              aria-label={`${title}: ${formatCount(total("succeeded"))} succeeded, ${formatCount(total("failed"))} failed. Arrow keys read one ${bucket} at a time.`}
              className="relative min-w-0 flex-1 rounded-sm focus:outline-hidden focus-visible:ring-1 focus-visible:ring-sky-500">
              <div className="flex" style={{ height: PLOT }}>
                {series.map((p, i) => (
                  <div key={p.at} onMouseEnter={() => setActive(i)} data-testid="outcome-column"
                    className={clsx("flex min-w-0 flex-1 flex-col items-center", active === i && "bg-slate-800/60")}>
                    <Column height={up * unit} className="justify-end">
                      {p.other > 0 && <Bar height={p.other * unit} className={clsx("bg-slate-500 rounded-t", p.succeeded > 0 && "mb-0.5")} />}
                      {p.succeeded > 0 && <Bar height={p.succeeded * unit} className={clsx("bg-emerald-500", p.other === 0 && "rounded-t")} />}
                    </Column>
                    <Column height={down * unit}>
                      {p.failed > 0 && <Bar height={p.failed * unit} className="bg-red-500 rounded-b" />}
                    </Column>
                  </div>
                ))}
              </div>
              <div aria-hidden className="absolute inset-x-0 h-px bg-slate-600" style={{ top: up * unit }} />
            </div>
          </div>
          <div aria-hidden className="ml-10 mt-1 flex text-[10px] text-slate-500">
            {series.map((p, i) => (
              <span key={p.at} className="relative h-3 min-w-0 flex-1">
                {i % labelEvery === 0 && (
                  <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap">{timeLabel(p.at, bucket)}</span>
                )}
              </span>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function LegendItem({ color, label, value }: { color: string; label: string; value: number }) {
  return (
    <li className="flex items-center gap-1.5">
      <span aria-hidden className={clsx("h-2 w-2 rounded-xs", color)} />
      {label} <b className="font-semibold text-slate-200">{formatCount(value)}</b>
    </li>
  );
}

function Column({ height, className, children }: { height: number; className?: string; children: React.ReactNode }) {
  return <div style={{ height }} className={clsx("flex w-full flex-col items-center px-px", className)}>{children}</div>;
}

/** At least two pixels: one failed run among thousands must not disappear. */
function Bar({ height, className }: { height: number; className: string }) {
  return <div style={{ height: Math.max(2, height) }} className={clsx("w-full max-w-6 shrink-0", className)} />;
}

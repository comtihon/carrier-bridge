"use client";

import { clsx } from "clsx";
import { PANEL_META, type PanelId } from "../panels/dock";
import { recordedLate, type Period, type StatsHead } from "@/lib/statistics";
import { PeriodPicker } from "./PeriodPicker";

/** "Statistics since …": only when recording began after the period did. */
export function SinceNote({ head }: { head: Pick<StatsHead, "from" | "recorded_since"> }) {
  const since = recordedLate(head);
  if (!since) return null;
  return <p className="text-[11px] text-slate-500">Statistics since {since}. Earlier use was not recorded.</p>;
}

/**
 * The frame of a panel's main screen: its name, one period picker for all it
 * shows, and where recording started. The content scrolls, unless `fill`
 * (canvases) gives it the remaining height. `stale`: the numbers of the last
 * period are still shown while the new ones load.
 */
export function StatsFrame({ panel, title, period, onPeriod, head, error, stale = false, actions, fill = false, children }: {
  panel: PanelId;
  title?: string;
  period: Period;
  onPeriod: (period: Period) => void;
  head?: StatsHead;
  error?: string | null;
  stale?: boolean;
  actions?: React.ReactNode;
  fill?: boolean;
  children: React.ReactNode;
}) {
  const { label, icon: Icon, accent } = PANEL_META[panel];
  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 px-6 py-3 border-b border-slate-800 shrink-0">
        <Icon className={clsx("w-4 h-4", accent)} />
        <h2 className="text-sm font-bold text-white">{title ?? label}</h2>
        {head && <SinceNote head={head} />}
        <span className="flex-1" />
        {actions}
        <PeriodPicker value={period} onChange={onPeriod} />
      </header>
      {error && <p role="alert" className="mx-6 mt-3 text-xs text-red-400">{error}</p>}
      <div aria-busy={stale}
        className={clsx("flex-1 min-h-0 transition-opacity motion-reduce:transition-none", stale && "opacity-60",
          fill ? "flex flex-col" : "overflow-y-auto px-6 py-4 space-y-4")}>
        {children}
      </div>
    </div>
  );
}

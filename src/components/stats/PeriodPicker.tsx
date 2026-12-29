"use client";

import { clsx } from "clsx";
import { PERIODS, PERIOD_LABELS, type Period } from "@/lib/statistics";

/** 24h / 7d / 30d. One per screen, above everything it scopes. */
export function PeriodPicker({ value, onChange }: { value: Period; onChange: (period: Period) => void }) {
  return (
    <div role="group" aria-label="Period" className="flex rounded-lg border border-slate-700 bg-slate-900/60 p-0.5">
      {PERIODS.map((period) => (
        <button key={period} type="button" onClick={() => onChange(period)}
          aria-pressed={value === period} title={PERIOD_LABELS[period]}
          className={clsx(
            "px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors",
            value === period ? "bg-slate-700 text-white" : "text-slate-400 hover:text-slate-200",
          )}>
          {period}
        </button>
      ))}
    </div>
  );
}

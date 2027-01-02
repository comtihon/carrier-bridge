"use client";

import { useId } from "react";
import type { ChatCaps, UsageStanding } from "@/lib/chatApi";
import { NO_CAPS } from "@/lib/chatSettings";
import { standingParts } from "@/lib/chatUsage";
import { formatClock } from "@/lib/runners";
import { dsFieldCls } from "../../fieldStyles";

/** A number, or nothing. Keeps what is typed out of the way of "0." and the like. */
export function NumberField({ label, value, step = 1, max, required, onChange }: {
  label: string; value: number | null; step?: number | "any"; max?: number; required?: boolean; onChange: (value: number | null) => void;
}) {
  const id = useId();
  return (
    <div className="space-y-1 min-w-0">
      <label htmlFor={id} className="block text-[11px] text-slate-400">{label}</label>
      <input id={id} type="number" min={0} max={max} required={required} step={step} className={dsFieldCls} defaultValue={value ?? ""}
        onChange={(e) => onChange(e.target.value === "" || Number.isNaN(e.target.valueAsNumber) ? null : e.target.valueAsNumber)} />
    </div>
  );
}

/** Caps, empty = none, and how much of them is used. */
export function CapsFields({ caps, standing, onChange }: {
  caps: ChatCaps | null;
  standing: UsageStanding | undefined;
  onChange: (caps: ChatCaps) => void;
}) {
  const id = useId();
  const value = caps ?? NO_CAPS;
  const set = (change: Partial<ChatCaps>) => onChange({ ...value, ...change });
  return (
    <fieldset className="space-y-2">
      <legend className="text-[11px] text-slate-400">Limits (empty = no limit)</legend>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div className="space-y-1">
          <label htmlFor={id} className="block text-[11px] text-slate-400">Per</label>
          <select id={id} className={dsFieldCls} value={value.period} onChange={(e) => set({ period: e.target.value as ChatCaps["period"] })}>
            <option value="day">Day (UTC)</option>
            <option value="month">Month (UTC)</option>
          </select>
        </div>
        <NumberField label="Messages" value={value.messages} onChange={(messages) => set({ messages })} />
        <NumberField label="Tokens" value={value.tokens} onChange={(tokens) => set({ tokens })} />
        <NumberField label="Cost (USD)" step="any" value={value.cost_usd} onChange={(cost_usd) => set({ cost_usd })} />
      </div>
      {standing && <UseLine standing={standing} />}
    </fieldset>
  );
}

export function UseLine({ standing: s }: { standing: UsageStanding }) {
  const capped = s.caps !== null;
  return (
    <p className={`text-[11px] ${s.state === "blocked" ? "text-red-300" : s.state === "warning" ? "text-amber-300" : "text-slate-400"}`}>
      Used {s.period === "day" ? "today" : "this month"}: {standingParts(s).join(", ")}
      {capped && ` (${Math.floor(s.part * 100)}%${s.state === "blocked" ? ", blocked" : ""}); resets ${formatClock(s.resets_at)}`}
    </p>
  );
}

"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { ModelPrice } from "@/lib/chatApi";
import { dsFieldCls } from "../../fieldStyles";
import { NumberField } from "./CapsFields";

/** Prices of models whose provider does not say what an answer cost. */
export function PriceFields({ prices, onChange }: { prices: ModelPrice[]; onChange: (prices: ModelPrice[]) => void }) {
  // Rows have no id of their own, and the model name is being typed.
  const [keys, setKeys] = useState(() => prices.map((_, i) => i));
  const set = (at: number, change: Partial<ModelPrice>) => onChange(prices.map((p, i) => (i === at ? { ...p, ...change } : p)));
  return (
    <div className="space-y-2">
      {prices.map((price, i) => (
        <div key={keys[i]} role="group" aria-label={`Price of ${price.model || "a model"}`} className="flex items-end gap-2">
          <label className="flex-2 min-w-0 space-y-1">
            <span className="block text-[11px] text-slate-400">Model</span>
            <input className={dsFieldCls} value={price.model} onChange={(e) => set(i, { model: e.target.value })} />
          </label>
          <div className="flex-1 min-w-0"><NumberField label="Input" step="any" value={price.input} onChange={(v) => set(i, { input: v ?? 0 })} /></div>
          <div className="flex-1 min-w-0"><NumberField label="Cached input" step="any" value={price.cached_input} onChange={(v) => set(i, { cached_input: v })} /></div>
          <div className="flex-1 min-w-0"><NumberField label="Output" step="any" value={price.output} onChange={(v) => set(i, { output: v ?? 0 })} /></div>
          <button type="button" title="Remove" aria-label={`Remove the price of ${price.model || "this model"}`}
            onClick={() => { setKeys(keys.filter((_, k) => k !== i)); onChange(prices.filter((_, k) => k !== i)); }}
            className="p-2 rounded-sm text-slate-500 hover:text-red-400 hover:bg-slate-800"><Trash2 className="w-3.5 h-3.5" /></button>
        </div>
      ))}
      <button type="button"
        onClick={() => { setKeys([...keys, Math.max(-1, ...keys) + 1]); onChange([...prices, { model: "", input: 0, cached_input: null, output: 0 }]); }}
        className="flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-700 hover:bg-slate-800 text-[11px] font-semibold text-slate-300 transition-colors">
        <Plus className="w-3 h-3" />Add price
      </button>
    </div>
  );
}

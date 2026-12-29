"use client";

import { useState } from "react";
import { clsx } from "clsx";

export interface RankedBar {
  id: string;
  label: string;
  value: number;
  /** The value as text, shown at the end of the bar. */
  text: string;
  /** A muted note under the name, e.g. "3 active now". */
  note?: string;
  /** Opens the item; without it the name is plain text. */
  onOpen?: () => void;
}

/**
 * Names with a bar and a number each, in the order given. More than `limit`
 * are behind "Show all". One hue: the length says it, not the colour.
 */
export function RankedBars({ title, items, limit = 10, empty = "Nothing in this period." }: {
  title: string;
  items: RankedBar[];
  limit?: number;
  empty?: string;
}) {
  const [all, setAll] = useState(false);
  const max = Math.max(0, ...items.map((i) => i.value));
  const shown = all ? items : items.slice(0, limit);
  return (
    <section aria-label={title} className="min-w-0 rounded-xl border border-slate-800 bg-slate-900/50 px-4 py-3">
      <h3 className="text-xs font-semibold text-slate-200">{title}</h3>
      {items.length === 0 && <p className="mt-2 text-xs text-slate-500">{empty}</p>}
      <ol className="mt-2 space-y-0.5">
        {shown.map((item) => (
          <li key={item.id} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_4.5rem] items-center gap-3 py-1 text-xs">
            <span className="min-w-0">
              {item.onOpen ? (
                <button type="button" onClick={item.onOpen} title={item.label}
                  className="block max-w-full truncate text-left text-slate-200 hover:text-sky-300 hover:underline">
                  {item.label}
                </button>
              ) : (
                <span title={item.label} className="block truncate text-slate-300">{item.label}</span>
              )}
              {item.note && <span className="block truncate text-[10px] text-slate-500">{item.note}</span>}
            </span>
            <span aria-hidden className="h-2">
              <span className={clsx("block h-full rounded-r bg-sky-500", item.value > 0 && "min-w-0.5")}
                style={{ width: max > 0 ? `${(item.value / max) * 100}%` : 0 }} />
            </span>
            <span className="text-right tabular-nums text-slate-300">{item.text}</span>
          </li>
        ))}
      </ol>
      {items.length > limit && (
        <button type="button" onClick={() => setAll(!all)} aria-expanded={all}
          className="mt-1 text-[11px] text-sky-400 hover:underline">
          {all ? `Show the first ${limit}` : `Show all ${items.length}`}
        </button>
      )}
    </section>
  );
}

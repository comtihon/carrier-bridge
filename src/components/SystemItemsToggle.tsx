"use client";

import { clsx } from "clsx";
import { ServerCog } from "lucide-react";
import type { SystemFilter } from "@/hooks/useSystemItems";

/** Shows or hides what carrier and its integrations bring along. A gear, not a shield: that one means approvals. */
export function SystemItemsToggle({ filter, items }: {
  filter: SystemFilter;
  /** What the panel lists, e.g. "workflows". */
  items: string;
}) {
  if (!filter.available) return null;
  const { shown, setShown } = filter;
  return (
    <button type="button" onClick={() => setShown(!shown)} aria-pressed={shown}
      aria-label={`Show system ${items}`}
      title={shown ? `System ${items} are shown: click to hide them` : `System ${items} are hidden: click to show them`}
      className={clsx(
        "shrink-0 p-1.5 rounded-lg border transition-colors",
        shown ? "border-indigo-700 bg-indigo-950/50 text-indigo-200" : "border-slate-700 bg-slate-800/60 text-slate-500 hover:text-slate-200",
      )}>
      <ServerCog className="w-3.5 h-3.5" />
    </button>
  );
}

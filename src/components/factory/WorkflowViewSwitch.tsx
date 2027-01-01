"use client";

import { clsx } from "clsx";
import { Factory, Pencil } from "lucide-react";

const VIEWS = [
  { view: "edit", label: "Edit", icon: Pencil },
  { view: "runs", label: "Runs", icon: Factory },
] as const;

/** The two sides of a saved workflow: its definition, and its runs on it. */
export function WorkflowViewSwitch({ view, onSwitch }: {
  view: "edit" | "runs";
  onSwitch: () => void;
}) {
  return (
    <div role="group" aria-label="View of the workflow" className="flex shrink-0 rounded-lg border border-slate-700 bg-slate-900 p-0.5">
      {VIEWS.map(({ view: of, label, icon: Icon }) => (
        <button key={of} type="button" aria-pressed={of === view} onClick={of === view ? undefined : onSwitch}
          className={clsx("flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold",
            of === view ? "bg-slate-700 text-white" : "text-slate-400 hover:text-slate-200")}>
          <Icon className="h-3 w-3" aria-hidden />{label}
        </button>
      ))}
    </div>
  );
}

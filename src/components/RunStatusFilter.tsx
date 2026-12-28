"use client";

import { useEffect, useId, useRef, useState } from "react";
import { clsx } from "clsx";
import { ChevronDown, Filter } from "lucide-react";
import { matchesStatusFilter } from "@/lib/runOutcome";
import type { WorkflowRun, WorkflowStatus } from "@/lib/types";

export const STATUS_OPTIONS: { label: string; value: WorkflowStatus }[] = [
  { label: "Running",  value: "running" },
  { label: "Approval", value: "waiting_approval" },
  { label: "Asking",   value: "asking_context" },
  { label: "Done",     value: "completed" },
  { label: "Failed",   value: "failed" },
];

/** A run passes when no status is chosen, or when it matches any chosen one. */
export function matchesAnyStatus(run: WorkflowRun, selected: ReadonlySet<WorkflowStatus>): boolean {
  if (selected.size === 0) return true;
  for (const status of selected) if (matchesStatusFilter(run, status)) return true;
  return false;
}

/**
 * One compact "Status" button; its popup holds a checkbox per status. None
 * checked means every status. Escape or a click outside closes the popup and
 * focus goes back to the button.
 */
export function RunStatusFilter({ selected, onChange }: {
  selected: ReadonlySet<WorkflowStatus>;
  onChange: (next: Set<WorkflowStatus>) => void;
}) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const popupId = useId();

  useEffect(() => {
    if (!open) return;
    const close = () => { setOpen(false); buttonRef.current?.focus(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); close(); } };
    const onPointer = (e: MouseEvent) => {
      const target = e.target as Node;
      if (popupRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      close();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onPointer);
    };
  }, [open]);

  // Move focus into the popup when it opens, so the keyboard can reach the boxes.
  useEffect(() => {
    if (open) popupRef.current?.querySelector<HTMLInputElement>("input")?.focus();
  }, [open]);

  const toggle = (value: WorkflowStatus) => {
    const next = new Set(selected);
    if (next.has(value)) next.delete(value); else next.add(value);
    onChange(next);
  };

  const count = selected.size;
  return (
    <div className="relative shrink-0">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? popupId : undefined}
        aria-label={count ? `Status filter, ${count} selected` : "Status filter"}
        className={clsx(
          "flex items-center gap-1 px-2 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors",
          count ? "border-sky-700 bg-sky-950/50 text-sky-200" : "border-slate-700 bg-slate-800/60 text-slate-400 hover:text-slate-200",
        )}
      >
        <Filter className="w-3 h-3" />
        Status
        {count > 0 && (
          <span className="min-w-4 h-4 px-1 rounded-full bg-sky-600 text-white text-[9px] flex items-center justify-center">{count}</span>
        )}
        <ChevronDown className="w-3 h-3" />
      </button>
      {open && (
        <div
          ref={popupRef}
          id={popupId}
          role="dialog"
          aria-label="Filter runs by status"
          className="absolute right-0 top-full mt-1 z-20 w-40 rounded-lg border border-slate-700 bg-slate-900 shadow-xl p-2 space-y-1"
        >
          {STATUS_OPTIONS.map(({ label, value }) => (
            <label key={value} className="flex items-center gap-2 px-1 py-0.5 rounded-sm text-xs text-slate-300 hover:bg-slate-800 cursor-pointer">
              <input type="checkbox" checked={selected.has(value)} onChange={() => toggle(value)}
                className="accent-sky-500" />
              {label}
            </label>
          ))}
          <div className="flex justify-end pt-1 border-t border-slate-800">
            <button type="button" disabled={count === 0} onClick={() => onChange(new Set())}
              className="text-[10px] text-sky-400 hover:text-sky-300 disabled:opacity-40 disabled:cursor-not-allowed">
              Show all
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

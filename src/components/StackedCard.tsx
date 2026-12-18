"use client";

import type { ReactNode } from "react";
import { clsx } from "clsx";
import { ChevronDown, ChevronRight } from "lucide-react";

/**
 * A card drawn as a stack: up to two card edges peek out underneath, so a row
 * that stands for several items (a workflow's runs, an integration's
 * workflows) reads as a pile rather than as one item.
 */
export function StackedCard({ count, tinted, className, children }: {
  /** How many items the stack stands for; one item draws no edges. */
  count: number;
  /** System (integration) stacks are tinted like their rows. */
  tinted: boolean;
  /** Border and background of the top card. */
  className: string;
  children: ReactNode;
}) {
  const layers = Math.min(2, Math.max(0, count - 1));
  return (
    <div className="relative" style={{ paddingBottom: layers * 4 }}>
      {Array.from({ length: layers }, (_, i) => (
        <div key={i} aria-hidden
          className={clsx("absolute inset-x-0 rounded-xl border", tinted ? "border-indigo-900/60 bg-indigo-950/30" : "border-slate-800 bg-slate-900/60")}
          style={{ top: (i + 1) * 4, bottom: (layers - 1 - i) * 4, left: (i + 1) * 4, right: (i + 1) * 4, zIndex: layers - i - 1 }} />
      ))}
      <div className={clsx("relative z-10 rounded-xl border transition-all", className)}>
        {children}
      </div>
    </div>
  );
}

/** The fold/unfold row at the top of a stack. */
export function StackToggle({ open, onToggle, label, children }: {
  open: boolean;
  onToggle: () => void;
  /** Accessible name, e.g. "Unfold Nightly: 3 runs". */
  label: string;
  children: ReactNode;
}) {
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <button type="button" onClick={onToggle} aria-expanded={open} aria-label={label}
      className="w-full flex items-center gap-1.5 px-3 pt-2 text-left">
      <Chevron className="w-3 h-3 shrink-0 text-slate-500" />
      {children}
    </button>
  );
}

/** What an open stack lists, indented under it. */
export function StackChildren({ testId, children }: { testId?: string; children: ReactNode }) {
  return (
    <div className="ml-3 mt-1 pl-2 border-l border-slate-800 flex flex-col gap-1" data-testid={testId}>
      {children}
    </div>
  );
}

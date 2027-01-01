"use client";

import { ArrowLeft, Search, TriangleAlert } from "lucide-react";
import type { StepLoad } from "@/lib/factory/stepLimits";
import { WorkflowViewSwitch } from "./WorkflowViewSwitch";

export interface Bottleneck {
  station: string;
  name: string;
  load: StepLoad;
}

/** The workflow's name, its runs in numbers, and where it jams. */
export function FactoryHeader({ name, counts, bottlenecks, onShow, onSearch, onEdit, onList }: {
  name: string;
  counts: { working: number; waiting: number; decision: number };
  bottlenecks: Bottleneck[];
  /** Brings a station into view. */
  onShow: (station: string) => void;
  onSearch: () => void;
  /** Absent for a workflow that is gone. */
  onEdit?: () => void;
  onList: () => void;
}) {
  const numbers = [
    `${counts.working} running`, `${counts.waiting} waiting`, ...(counts.decision ? [`${counts.decision} need${counts.decision === 1 ? "s" : ""} a decision`] : []),
  ].join(" · ");
  return (
    <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-slate-800 px-4 py-2 text-xs text-slate-400">
      {/* On a phone the list is not beside the view. */}
      <button type="button" onClick={onList} aria-label="All workflows" className="rounded-sm p-1 hover:bg-slate-800 md:hidden">
        <ArrowLeft className="h-4 w-4" aria-hidden />
      </button>
      <h2 className="min-w-0 truncate text-sm font-semibold text-slate-200">{name}</h2>
      {onEdit && <WorkflowViewSwitch view="runs" onSwitch={onEdit} />}
      <p className="flex-1 whitespace-nowrap">{numbers}</p>
      {bottlenecks.length > 0 && (
        <div className="flex min-w-0 flex-wrap items-center gap-x-1 text-[11px] text-amber-200">
          <TriangleAlert className="h-3 w-3 shrink-0" aria-hidden />
          <span>{bottlenecks.length === 1 ? "Bottleneck:" : "Bottlenecks:"}</span>
          {bottlenecks.map(({ station, name: where, load }) => (
            <button key={station} type="button" onClick={() => onShow(station)} title={`Show it. ${load.name}: ${load.words}`}
              className="max-w-44 truncate rounded-sm px-1 py-0.5 font-semibold underline decoration-amber-700 underline-offset-2 hover:bg-amber-950">{where}</button>
          ))}
        </div>
      )}
      <button type="button" onClick={onSearch}
        className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/60 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-800">
        <Search className="h-3 w-3" aria-hidden />All runs
      </button>
    </header>
  );
}

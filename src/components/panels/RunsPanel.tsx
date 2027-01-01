"use client";

import { useState } from "react";
import { clsx } from "clsx";
import { Layers, Loader2, Plus, Search, Star, X } from "lucide-react";
import { RunStatusFilter } from "../RunStatusFilter";
import { SystemItemsToggle } from "../SystemItemsToggle";
import { SystemWorkflowTag } from "../SystemWorkflowTag";
import { useCurrentUser } from "../Visibility";
import { usePersistentBoolean } from "@/hooks/usePersistentBoolean";
import type { SystemFilter } from "@/hooks/useSystemItems";
import { useWorkflowRows } from "@/hooks/useWorkflowRows";
import { hasRunsIn, type RunCountKey, type RunCounts, type WorkflowRow } from "@/lib/factory/workflowCounts";
import { visibleWorkflows } from "@/lib/integrationWorkflows";
import { SYSTEM_ROW, systemWorkflowLabel } from "@/lib/systemWorkflow";
import type { WorkflowRun } from "@/lib/types";
import { PanelShell } from "./dock";
import { WorkflowGroups } from "./WorkflowGroups";

/** localStorage key of the panel's grouping choice. Not `runs.group`: older versions grouped runs by workflow with it. */
export const GROUP_RUNS_KEY = "carrier-bridge.runs.by-team";

/** Every workflow with its runs in numbers; pressing one opens its runs on its graph. */
export function RunsPanel({ selectedId, hiddenIds, systemFilter, waitingForPerson, changed, onOpen, onNew, onClose }: {
  /** The workflow that is open, in whichever view, or whose run is. */
  selectedId: string | null;
  /** Workflows whose runs the user hid. */
  hiddenIds: ReadonlySet<string>;
  systemFilter: SystemFilter;
  waitingForPerson: WorkflowRun[];
  /** Counts up when workflows were starred, added or deleted here. */
  changed: number;
  onOpen: (workflowId: string) => void;
  onNew: () => void;
  onClose: () => void;
}) {
  const me = useCurrentUser();
  const { rows, counted, loading, error } = useWorkflowRows({ includeSystem: systemFilter.includeSystem, waitingForPerson, changed });
  const [search, setSearch] = useState("");
  const [states, setStates] = useState<Set<RunCountKey>>(() => new Set());
  const [grouped, setGrouped] = usePersistentBoolean(GROUP_RUNS_KEY, false);

  const all = visibleWorkflows(rows, me).filter((row) => !hiddenIds.has(row.id));
  const wanted = search.trim().toLowerCase();
  const shown = all.filter((row) => hasRunsIn(row, states) && row.name.toLowerCase().includes(wanted));
  const card = (row: WorkflowRow) => <WorkflowRunsCard key={row.id} row={row} counted={counted} selected={row.id === selectedId} onOpen={() => onOpen(row.id)} />;

  return (
    <PanelShell id="runs" onClose={onClose}
      actions={
        <button onClick={onNew} title="New run"
          className="flex items-center gap-1 px-2 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-semibold transition-colors">
          <Plus className="w-3 h-3" />New
        </button>
      }>
      <div className="flex flex-wrap items-center gap-1 px-2 pt-2 shrink-0">
        <div className="relative basis-full">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500 pointer-events-none" aria-hidden />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search workflows…" aria-label="Search workflows"
            className="w-full pl-8 pr-7 py-1.5 text-xs bg-slate-800/60 border border-slate-700 rounded-lg text-slate-200 placeholder:text-slate-500 focus:outline-hidden focus:border-sky-600 transition-colors" />
          {search && (
            <button type="button" aria-label="Clear search" onClick={() => setSearch("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300">
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
        <RunStatusFilter selected={states} onChange={setStates} />
        <SystemItemsToggle filter={systemFilter} items="runs" />
        <button type="button" onClick={() => setGrouped(!grouped)} aria-pressed={grouped} aria-label="Group by team"
          title={grouped ? "Grouped by team, system workflows by integration: click to list every workflow" : "Group by team, system workflows by integration"}
          className={clsx("shrink-0 p-1.5 rounded-lg border transition-colors",
            grouped ? "border-sky-700 bg-sky-950/50 text-sky-200" : "border-slate-700 bg-slate-800/60 text-slate-400 hover:text-slate-200")}>
          <Layers className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1">
        {error !== undefined && (
          <p role="alert" className="text-[10px] text-red-400 bg-red-950/30 border border-red-800 rounded-sm px-2 py-1">
            {error instanceof Error ? error.message : "Failed to load runs"}
          </p>
        )}
        {grouped
          ? <WorkflowGroups workflows={shown} byTeam selectedId={selectedId} renderWorkflow={card} stackNote={(inStack) => (counted ? <Counts counts={sum(inStack)} /> : null)} />
          : shown.map(card)}
        {loading && rows.length === 0 && <Loader2 className="w-4 h-4 mx-auto my-4 text-slate-600 animate-spin motion-reduce:animate-none" aria-label="Loading" />}
        {!loading && error === undefined && shown.length === 0 && (
          all.length === 0
            ? <p className="text-xs text-slate-500 text-center py-4">No workflows yet.</p>
            : (
              <div className="flex flex-col items-center gap-1.5 py-4 text-center">
                <p className="text-xs text-slate-500">No workflows match your filter.</p>
                <button type="button" onClick={() => { setSearch(""); setStates(new Set()); }} className="text-[10px] text-sky-400 hover:text-sky-300">Clear filters</button>
              </div>
            )
        )}
      </div>
    </PanelShell>
  );
}

function WorkflowRunsCard({ row, counted, selected, onOpen }: { row: WorkflowRow; counted: boolean; selected: boolean; onOpen: () => void }) {
  const system = systemWorkflowLabel(row);
  return (
    <button type="button" onClick={onOpen} aria-current={selected || undefined}
      className={clsx("block w-full rounded-xl border px-3 py-2 text-left transition-colors",
        selected ? "border-sky-600 bg-sky-950/40" : system ? SYSTEM_ROW : "border-slate-800 bg-slate-900/40 hover:border-slate-700 hover:bg-slate-800/40")}>
      <span className="flex items-center gap-1.5">
        {row.starred && <Star className="w-3 h-3 shrink-0 fill-amber-400 text-amber-400" aria-label="Starred" />}
        <span className="flex-1 truncate text-xs font-semibold text-slate-200" title={row.name}>{row.name}</span>
        {row.enabled === false && <span className="shrink-0 text-[10px] text-slate-500">disabled</span>}
        {row.gone && <span className="shrink-0 text-[10px] text-slate-500" title="Deleted, or not yours to see any more. Its runs are kept.">no longer there</span>}
        {system && <SystemWorkflowTag label={system} />}
      </span>
      {counted && <Counts counts={row.counts} />}
    </button>
  );
}

const COUNTS: { key: RunCountKey; label: string; color: string }[] = [
  { key: "running", label: "running", color: "text-sky-400" },
  { key: "waiting", label: "waiting", color: "text-amber-300" },
  { key: "succeeded", label: "succeeded", color: "text-emerald-400" },
  { key: "failed", label: "failed", color: "text-red-400" },
  { key: "stopped", label: "stopped", color: "text-slate-400" },
];

/** How runs stand, in words; only the states that have runs. */
function Counts({ counts }: { counts: RunCounts }) {
  const shown = COUNTS.filter(({ key }) => counts[key] > 0);
  return (
    <span className="flex flex-wrap items-center gap-x-2 pt-0.5 text-[10px]">
      {shown.length + counts.decision === 0 && <span className="text-slate-500">No runs yet</span>}
      {shown.map(({ key, label, color }) => (
        <span key={key} className={clsx("font-semibold", color)}>{counts[key].toLocaleString()} {label}</span>
      ))}
      {counts.decision > 0 && (
        <span className="rounded-sm bg-orange-900 px-1 font-semibold text-orange-100">{counts.decision} need{counts.decision === 1 ? "s" : ""} approval</span>
      )}
    </span>
  );
}

function sum(rows: WorkflowRow[]): RunCounts {
  const total = (key: RunCountKey) => rows.reduce((all, row) => all + row.counts[key], 0);
  return { running: total("running"), waiting: total("waiting"), decision: total("decision"), succeeded: total("succeeded"), failed: total("failed"), stopped: total("stopped") };
}

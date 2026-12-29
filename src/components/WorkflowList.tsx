"use client";

import { useState, useMemo } from "react";
import { clsx } from "clsx";
import { Layers, Search, X } from "lucide-react";
import { RunCard } from "./RunCard";
import { RunGroupList } from "./RunGroupList";
import { RunStatusFilter, matchesAnyStatus } from "./RunStatusFilter";
import { SystemItemsToggle } from "./SystemItemsToggle";
import type { SystemFilter } from "@/hooks/useSystemItems";
import { usePersistentBoolean } from "@/hooks/usePersistentBoolean";
import type { WorkflowRun, WorkflowStatus } from "@/lib/types";

/** localStorage key of the runs panel's "group by workflow" choice. */
export const GROUP_RUNS_KEY = "carrier-bridge.runs.group";

interface Props {
  runIds: string[];
  runs: Record<string, WorkflowRun>;
  selectedRunId: string | null;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
  page?: number;
  total?: number;
  pageSize?: number;
  onPrev?: () => void;
  onNext?: () => void;
  /** Workflows the user hid: their runs stay out of the grouped view too. */
  excludeWorkflowIds?: string[];
  /** Whether runs of system workflows are listed; no toggle without it. */
  systemFilter?: SystemFilter;
  /** The "group by workflow" choice, for a caller that orders the runs by it. Kept here otherwise. */
  grouping?: [grouped: boolean, setGrouped: (grouped: boolean) => void];
}

const NO_EXCLUDED: string[] = [];

export function WorkflowList({
  runIds, runs, selectedRunId, onSelect, onRemove, page, total, pageSize, onPrev, onNext,
  excludeWorkflowIds = NO_EXCLUDED, systemFilter, grouping,
}: Props) {
  const [search, setSearch] = useState("");
  const [statuses, setStatuses] = useState<Set<WorkflowStatus>>(() => new Set());
  const ownGrouping = usePersistentBoolean(GROUP_RUNS_KEY, false);
  const [grouped, setGrouped] = grouping ?? ownGrouping;

  const filteredIds = useMemo(() => {
    return runIds.filter((id) => {
      const run = runs[id];
      if (!run) return statuses.size === 0 && !search;
      if (!matchesAnyStatus(run, statuses)) return false;
      if (search) {
        const q = search.toLowerCase();
        return (
          run.workflow_name.toLowerCase().includes(q) ||
          run.user_request.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [runIds, runs, statuses, search]);

  const isFiltered = search !== "" || statuses.size > 0;

  // With system items hidden the list can be empty for that reason alone: the
  // toggle has to stay in reach.
  if (runIds.length === 0 && !grouped && !systemFilter?.available) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-3 px-4 text-center">
        <p className="text-3xl">🤖</p>
        <p className="text-sm text-slate-500">No runs yet.</p>
        <p className="text-xs text-slate-600">
          Use the chat to start a workflow, or click{" "}
          <span className="text-sky-400">New Run</span>.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 h-full">
      <div className="flex items-center gap-1 shrink-0">
        {/* Search input */}
        <div className="relative flex-1 min-w-0">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500 pointer-events-none" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search runs…"
            aria-label="Search runs"
            className="w-full pl-8 pr-7 py-1.5 text-xs bg-slate-800/60 border border-slate-700 rounded-lg text-slate-200 placeholder:text-slate-500 focus:outline-hidden focus:border-sky-600 transition-colors"
          />
          {search && (
            <button
              aria-label="Clear search"
              onClick={() => setSearch("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
        <RunStatusFilter selected={statuses} onChange={setStatuses} />
        {systemFilter && <SystemItemsToggle filter={systemFilter} items="runs" />}
        <button
          type="button"
          onClick={() => setGrouped(!grouped)}
          aria-pressed={grouped}
          aria-label="Group runs by workflow"
          title={grouped ? "Grouped by workflow — click to list every run" : "Group runs by workflow"}
          className={clsx(
            "shrink-0 p-1.5 rounded-lg border transition-colors",
            grouped ? "border-sky-700 bg-sky-950/50 text-sky-200" : "border-slate-700 bg-slate-800/60 text-slate-400 hover:text-slate-200",
          )}
        >
          <Layers className="w-3.5 h-3.5" />
        </button>
      </div>

      {grouped ? (
        <RunGroupList search={search} statuses={statuses} excludeWorkflowIds={excludeWorkflowIds}
          includeSystem={systemFilter?.includeSystem} selectedRunId={selectedRunId} onSelect={onSelect} />
      ) : (
        <>
          {/* List */}
          <div className="flex flex-col gap-1 overflow-y-auto pr-1 flex-1 min-h-0">
            {runIds.length === 0 ? (
              <p className="text-xs text-slate-500 text-center py-4">No runs yet.</p>
            ) : filteredIds.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-20 gap-1.5 text-center">
                <p className="text-xs text-slate-500">No runs match your filter.</p>
                <button
                  onClick={() => { setSearch(""); setStatuses(new Set()); }}
                  className="text-[10px] text-sky-400 hover:text-sky-300"
                >
                  Clear filters
                </button>
              </div>
            ) : (
              filteredIds.map((id) => (
                <RunCard key={id} id={id} run={runs[id]} selected={id === selectedRunId}
                  onSelect={onSelect} onRemove={onRemove} />
              ))
            )}
          </div>

          {/* Filter summary */}
          {isFiltered && (
            <p className="text-[10px] text-slate-600 text-center shrink-0">
              {filteredIds.length} of {runIds.length} runs
            </p>
          )}

          {/* Pagination footer */}
          {(onPrev || onNext) && total !== undefined && (
            <div className="flex items-center justify-between px-3 py-2 border-t border-slate-800 text-xs text-slate-500 shrink-0">
              <button
                onClick={onPrev}
                disabled={!onPrev || page === 0}
                className="px-2 py-1 rounded-sm hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                ← Prev
              </button>
              <span>
                {total === 0 ? "No runs" : `${(page ?? 0) * (pageSize ?? 20) + 1}–${Math.min(((page ?? 0) + 1) * (pageSize ?? 20), total)} of ${total}`}
              </span>
              <button
                onClick={onNext}
                disabled={!onNext || ((page ?? 0) + 1) * (pageSize ?? 20) >= (total ?? 0)}
                className="px-2 py-1 rounded-sm hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                Next →
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

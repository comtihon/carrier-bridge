"use client";

import { useState } from "react";
import { clsx } from "clsx";
import { ChevronDown, ChevronRight, Loader2 } from "lucide-react";
import { RunCard, RunCardBody, runRowClass } from "./RunCard";
import { SystemWorkflowTag } from "./SystemWorkflowTag";
import { matchesAnyStatus } from "./RunStatusFilter";
import { GROUP_RUNS_PAGE, useGroupRuns, useRunGroups } from "@/hooks/useRunGroups";
import { systemWorkflowLabel } from "@/lib/systemWorkflow";
import type { RunGroup, WorkflowStatus } from "@/lib/types";

/**
 * Runs grouped by workflow: each workflow is one stack with its newest run on
 * top and how many of its runs succeeded, failed or are still running.
 * Opening a stack lists that workflow's runs, ten a page.
 *
 * Search and the status filter apply to the stacks on the current page:
 * search to the workflow's name and the newest run's request, status to the
 * newest run.
 */
export function RunGroupList({ search, statuses, excludeWorkflowIds, selectedRunId, onSelect, pageSize = 20 }: {
  search: string;
  statuses: ReadonlySet<WorkflowStatus>;
  excludeWorkflowIds: string[];
  selectedRunId: string | null;
  onSelect: (id: string) => void;
  pageSize?: number;
}) {
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const { groups, total, error, isLoading } = useRunGroups(page, pageSize, excludeWorkflowIds);

  const q = search.toLowerCase();
  const shown = groups.filter((g) =>
    matchesAnyStatus(g.latest, statuses) &&
    (!q || g.workflow_name.toLowerCase().includes(q) || g.latest.user_request.toLowerCase().includes(q)),
  );

  return (
    <div className="flex flex-col gap-2 overflow-y-auto pr-1 flex-1 min-h-0" data-testid="run-groups">
      {error && (
        <p role="alert" className="text-[10px] text-red-400 bg-red-950/30 border border-red-800 rounded px-2 py-1">
          {error instanceof Error ? error.message : "Failed to load runs"}
        </p>
      )}
      {isLoading && groups.length === 0 && <Loader2 className="w-4 h-4 mx-auto my-4 text-slate-600 animate-spin" />}
      {!isLoading && !error && groups.length > 0 && shown.length === 0 && (
        <p className="text-xs text-slate-500 text-center py-4">No workflows match your filter.</p>
      )}
      {!isLoading && !error && groups.length === 0 && (
        <p className="text-xs text-slate-500 text-center py-4">No runs yet.</p>
      )}
      {shown.map((g) => (
        <RunStack key={g.workflow_id} group={g}
          open={open === g.workflow_id}
          onToggle={() => setOpen((o) => (o === g.workflow_id ? null : g.workflow_id))}
          selectedRunId={selectedRunId} onSelect={onSelect} />
      ))}
      {total > pageSize && (
        <Pager page={page} pageSize={pageSize} total={total} noun="workflows"
          onPrev={() => setPage((p) => Math.max(0, p - 1))}
          onNext={() => setPage((p) => p + 1)} />
      )}
    </div>
  );
}

function RunStack({ group, open, onToggle, selectedRunId, onSelect }: {
  group: RunGroup;
  open: boolean;
  onToggle: () => void;
  selectedRunId: string | null;
  onSelect: (id: string) => void;
}) {
  const system = systemWorkflowLabel({ integration: group.workflow_integration ?? group.latest.workflow_integration, managed_by: group.latest.workflow_managed_by });
  const layers = Math.min(2, Math.max(0, group.total - 1));
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <div data-testid={`run-group-${group.workflow_id}`}>
      <div className="relative" style={{ paddingBottom: layers * 4 }}>
        {/* The cards underneath: a stack of runs, not one run. */}
        {Array.from({ length: layers }, (_, i) => (
          <div key={i} aria-hidden
            className={clsx("absolute inset-x-0 rounded-xl border", system ? "border-indigo-900/60 bg-indigo-950/30" : "border-slate-800 bg-slate-900/60")}
            style={{ top: (i + 1) * 4, bottom: (layers - 1 - i) * 4, left: (i + 1) * 4, right: (i + 1) * 4, zIndex: layers - i - 1 }} />
        ))}
        <div className={clsx("relative z-10 rounded-xl border transition-all", runRowClass(group.latest.id === selectedRunId, !!system))}>
          <button type="button" onClick={onToggle} aria-expanded={open}
            aria-label={`${open ? "Fold" : "Unfold"} ${group.workflow_name}: ${group.total} run${group.total === 1 ? "" : "s"}`}
            className="w-full flex items-center gap-1.5 px-3 pt-2 text-left">
            <Chevron className="w-3 h-3 shrink-0 text-slate-500" />
            <span className="text-[11px] font-semibold text-slate-300 flex-1 truncate">{group.total} run{group.total === 1 ? "" : "s"}</span>
            {system && <SystemWorkflowTag label={system} />}
          </button>
          <Counts counts={group.counts} />
          <div role="button" tabIndex={0} className="px-3 pb-3 pt-1 cursor-pointer"
            aria-label={`Open the latest run of ${group.workflow_name}`}
            onClick={() => onSelect(group.latest.id)}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(group.latest.id); } }}>
            <RunCardBody run={group.latest} hideSystemTag />
          </div>
        </div>
      </div>
      {open && <GroupRuns workflowId={group.workflow_id} selectedRunId={selectedRunId} onSelect={onSelect} />}
    </div>
  );
}

/** Succeeded / failed / running, in words as well as colour. */
function Counts({ counts }: { counts: RunGroup["counts"] }) {
  return (
    <p className="flex items-center gap-2 px-3 pt-1 text-[10px] font-semibold" data-testid="run-group-counts">
      <span className="text-emerald-400">{counts.completed} succeeded</span>
      <span className="text-red-400">{counts.failed} failed</span>
      <span className="text-sky-400">{counts.running} running</span>
    </p>
  );
}

function GroupRuns({ workflowId, selectedRunId, onSelect }: {
  workflowId: string;
  selectedRunId: string | null;
  onSelect: (id: string) => void;
}) {
  const [page, setPage] = useState(0);
  const { runs, total, error, isLoading } = useGroupRuns(workflowId, page);
  return (
    <div className="ml-3 mt-1 pl-2 border-l border-slate-800 flex flex-col gap-1" data-testid={`group-runs-${workflowId}`}>
      {error && <p role="alert" className="text-[10px] text-red-400">{error instanceof Error ? error.message : "Failed to load runs"}</p>}
      {isLoading && runs.length === 0 && <Loader2 className="w-3 h-3 mx-auto my-2 text-slate-600 animate-spin" />}
      {runs.map((r) => (
        <RunCard key={r.id} id={r.id} run={r} selected={r.id === selectedRunId} onSelect={onSelect} />
      ))}
      {total > GROUP_RUNS_PAGE && (
        <Pager page={page} pageSize={GROUP_RUNS_PAGE} total={total} noun="runs"
          onPrev={() => setPage((p) => Math.max(0, p - 1))}
          onNext={() => setPage((p) => p + 1)} />
      )}
    </div>
  );
}

function Pager({ page, pageSize, total, noun, onPrev, onNext }: {
  page: number; pageSize: number; total: number; noun: string;
  onPrev: () => void; onNext: () => void;
}) {
  const first = page * pageSize + 1;
  const last = Math.min((page + 1) * pageSize, total);
  return (
    <div className="flex items-center justify-between px-1 py-1 text-[10px] text-slate-500">
      <button type="button" onClick={onPrev} disabled={page === 0} aria-label={`Previous ${noun}`}
        className="px-2 py-0.5 rounded hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed">← Prev</button>
      <span>{first}–{last} of {total}</span>
      <button type="button" onClick={onNext} disabled={last >= total} aria-label={`Next ${noun}`}
        className="px-2 py-0.5 rounded hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed">Next →</button>
    </div>
  );
}

"use client";

import { clsx } from "clsx";
import { Clock, Trash2 } from "lucide-react";
import { RunStatusBadge } from "./StatusBadge";
import { SystemWorkflowTag } from "./SystemWorkflowTag";
import { SYSTEM_ROW, systemWorkflowLabel } from "@/lib/systemWorkflow";
import type { WorkflowRun } from "@/lib/types";

export function RelativeTime({ iso }: { iso: string }) {
  const diff = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (diff < 60) return <span>{diff}s ago</span>;
  if (diff < 3600) return <span>{Math.floor(diff / 60)}m ago</span>;
  if (diff < 86400) return <span>{Math.floor(diff / 3600)}h ago</span>;
  return <span>{Math.floor(diff / 86400)}d ago</span>;
}

/** The label that marks a run of a default/system workflow, if it is one. */
export function runSystemLabel(run: WorkflowRun): string | null {
  return systemWorkflowLabel({ integration: run.workflow_integration, managed_by: run.workflow_managed_by });
}

/** What a run card shows: workflow, id, request, status and age. */
export function RunCardBody({ run, hideSystemTag = false }: {
  run: WorkflowRun;
  /** The caller already tags the workflow (a run stack does, in its header). */
  hideSystemTag?: boolean;
}) {
  const system = hideSystemTag ? null : runSystemLabel(run);
  return (
    <>
      <div className="flex items-start justify-between gap-2 pr-5">
        <p className="text-xs font-semibold text-slate-200 leading-snug line-clamp-1">
          {run.workflow_name}
        </p>
        {system && <SystemWorkflowTag label={system} />}
      </div>
      <p className="text-[10px] font-mono text-slate-500 truncate mt-0.5 select-all" title={run.id}>
        <span className="text-slate-600 not-italic">ID:</span> {run.id}
      </p>
      <p className="text-xs text-slate-500 line-clamp-2 mt-0.5">
        {run.user_request}
      </p>
      <div className="flex items-center justify-between mt-2">
        <RunStatusBadge run={run} size="xs" />
        <span className="text-[10px] text-slate-600 flex items-center gap-1">
          <Clock className="w-3 h-3" />
          <RelativeTime iso={run.created_at} />
        </span>
      </div>
      {run.status === "waiting_approval" &&
        run.interrupt_payload?.type !== "ask_context" && (
          <div className="mt-1.5 flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
            <span className="text-[10px] text-amber-400 font-medium">
              Awaiting approval
            </span>
          </div>
        )}
    </>
  );
}

/** Frame of a run row: selected, system-tinted or plain. */
export function runRowClass(selected: boolean, system: boolean): string {
  return selected
    ? "border-sky-600 bg-sky-950/40"
    : system
      ? SYSTEM_ROW
      : "border-slate-800 bg-slate-900/40 hover:border-slate-700 hover:bg-slate-800/40";
}

/** One run in the list. `id` without `run` is a run still loading. */
export function RunCard({ id, run, selected, onSelect, onRemove }: {
  id: string;
  run: WorkflowRun | undefined;
  selected: boolean;
  onSelect: (id: string) => void;
  onRemove?: (id: string) => void;
}) {
  return (
    <div
      className={clsx(
        "group relative rounded-xl border px-3 py-3 cursor-pointer transition-all",
        runRowClass(selected, !!run && runSystemLabel(run) !== null),
        !run && "opacity-50",
      )}
      data-testid={`run-${id}`}
      onClick={() => onSelect(id)}
    >
      {onRemove && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onRemove(id);
          }}
          className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded-sm hover:bg-slate-700 text-slate-500 hover:text-red-400 transition-all"
          title="Remove from list"
          aria-label="Remove from list"
        >
          <Trash2 className="w-3 h-3" />
        </button>
      )}
      {run ? (
        <RunCardBody run={run} />
      ) : (
        <div className="space-y-1">
          <p className="text-xs text-slate-400 font-mono truncate">{id}</p>
          <p className="text-[10px] text-slate-600">Loading…</p>
        </div>
      )}
    </div>
  );
}

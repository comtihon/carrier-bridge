"use client";

import { clsx } from "clsx";
import { Clock, Hourglass } from "lucide-react";
import { RelativeTime } from "../RelativeTime";
import type { WorkflowRun } from "@/lib/types";

/** A run that waits at an approval step (or with a question). It is answered in the run itself, where its reasons are. */
export function WaitingRunRow({ run, selected, onOpen }: {
  run: WorkflowRun;
  selected: boolean;
  onOpen?: (runId: string) => void;
}) {
  const asks = run.interrupt_payload?.type === "ask_context";
  const step = run.steps.find((s) => s.id === run.current_step)?.name || run.current_step;
  return (
    <button type="button" disabled={!onOpen} onClick={() => onOpen?.(run.id)} title="Open this run to answer"
      data-testid={`waiting-run-${run.id}`}
      className={clsx(
        "block w-full text-left rounded-xl border px-3 py-2.5 space-y-1 transition-colors",
        selected ? "border-amber-500 bg-amber-950/30" : "border-amber-800/70 bg-amber-950/10 hover:border-amber-700",
      )}>
      <span className="flex items-start gap-2">
        <Hourglass className="w-4 h-4 mt-0.5 shrink-0 text-amber-400" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-semibold text-slate-200 truncate">{run.workflow_name}</span>
          <span className="block text-[10px] text-slate-500 truncate mt-0.5">
            {asks ? "Run has a question" : "Run waits for approval"}{step ? ` · ${step}` : ""}
          </span>
        </span>
        <span className="shrink-0 px-1.5 py-0.5 rounded-sm border text-[10px] font-mono leading-none text-amber-300 bg-amber-950/40 border-amber-800">run</span>
      </span>
      {run.user_request && <span className="block text-[11px] text-slate-400 line-clamp-2">{run.user_request}</span>}
      <span className="flex items-center gap-1 text-[10px] text-slate-500">
        <Clock className="w-3 h-3" aria-hidden /><RelativeTime iso={run.updated_at || run.created_at} />
      </span>
    </button>
  );
}

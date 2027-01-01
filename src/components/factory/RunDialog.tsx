"use client";

import { ArrowLeft, ExternalLink, Loader2 } from "lucide-react";
import { ModalShell } from "../IntegrationWorkflows";
import { RunDecision } from "../RunDecision";
import { RunFields, shownFields } from "../RunValue";
import { RunStatusBadge } from "../StatusBadge";
import { StepDetail } from "../StepDetail";
import { useRunTrace } from "@/hooks/useRunTrace";
import { useWorkflowRun } from "@/hooks/useWorkflowRun";
import { askingStep, runTitle, type RunSpot } from "@/lib/factory/runPlaces";
import { formatAgo } from "@/lib/runners";
import { needsDecision, type EditableNodeConfig, type WorkflowRun } from "@/lib/types";
import { errorText } from "./errorText";

const ACTION = "flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/60 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-800";

/** What a run was started with. Once it has begun its state holds more than that, so only the known names are shown. */
function startInput(run: WorkflowRun): [string, unknown][] {
  const begun = (run.steps ?? []).some((step) => !!step.status && step.status !== "pending");
  return shownFields(run.intermediate_outputs).filter(([name, value]) =>
    value !== run.user_request && (!begun || ["input", "trigger_payload", "trigger_info"].includes(name)));
}

function RunInput({ run }: { run: WorkflowRun }) {
  return (
    <section aria-label="Input" className="space-y-2">
      <h3 className="text-[10px] font-medium uppercase tracking-wide text-slate-500">Input</h3>
      <RunFields fields={[["request", run.user_request || "(empty)"], ...startInput(run)]} />
    </section>
  );
}

/**
 * One run, opened from the graph or from a list: its input before the first step,
 * the decision it waits for, or the input and output of a step. Live: this one run
 * is read every few seconds while the dialog is open.
 */
export function RunDialog({ row, stepId, definition, spots, nameOf, onBack, onOpenRun, onChanged, onClose }: {
  /** The run as the graph or a list knows it. */
  row: WorkflowRun;
  /** The step to show; null for the run's input. */
  stepId: string | null;
  definition?: EditableNodeConfig;
  /** Where the run is now; empty once it has finished. */
  spots: RunSpot[];
  nameOf: (spot: RunSpot) => string;
  /** To the list it was opened from. */
  onBack?: () => void;
  onOpenRun: () => void;
  /** An answer or a restart: the graph should follow at once. */
  onChanged: () => void;
  onClose: () => void;
}) {
  const { run: full, error, refresh } = useWorkflowRun(row.id);
  const run = full ?? row;
  const step = full?.steps.find((s) => s.id === stepId);
  const trace = useRunTrace(step?.type === "llm" || step?.type === "action" ? row.id : null, run.status);
  const update = (updated: WorkflowRun) => {
    void refresh(updated);
    onChanged();
  };
  // By the run itself too: a list leaves out the question of an agent that is still at work.
  const asks = needsDecision(run) && (askingStep(run) === stepId
    || spots.some((spot) => spot.state === "decision" && spot.stepId === stepId));

  return (
    <ModalShell title={runTitle(run)} size="lg" onClose={onClose}>
      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
        <RunStatusBadge run={run} size="xs" />
        <p className="min-w-40 flex-1">
          {spots.length > 0 && <>Now at {spots.map((spot) => `${nameOf(spot)} (${spot.words})`).join(" and ")}. </>}
          Started {formatAgo(run.created_at)}, last change {formatAgo(run.updated_at)}.
        </p>
        {onBack && <button type="button" onClick={onBack} className={ACTION}><ArrowLeft className="h-3 w-3" aria-hidden />Back to the list</button>}
        <button type="button" onClick={onOpenRun} className={ACTION}><ExternalLink className="h-3 w-3" aria-hidden />Open run</button>
      </div>
      {error !== undefined && (
        <p role="alert" className="text-xs text-red-400">{errorText(error)}{full && " (what you see may be out of date)"}</p>
      )}
      {!full ? error === undefined && (
        <Loader2 className="mx-auto h-5 w-5 animate-spin text-slate-500 motion-reduce:animate-none" aria-label="Loading" />
      ) : asks ? (
        <>
          <RunDecision run={run} onUpdate={update} />
          <RunInput run={run} />
        </>
      ) : stepId && step ? (
        <StepDetail run={run} stepId={stepId} definition={definition} onUpdate={update} traceResponse={trace ?? undefined} />
      ) : <RunInput run={run} />}
    </ModalShell>
  );
}

"use client";

import type { WorkflowStepDefinition } from "@/lib/types";

/**
 * Why a step ended failed or skipped (`status_reason`, newer backends), shown
 * in the step detail. A reason already on screen (the Error box, a quality-gate
 * verdict) is not repeated.
 */
export function StepStatusReason({
  step,
  alreadyShown = [],
}: {
  step: Pick<WorkflowStepDefinition, "status" | "status_reason">;
  alreadyShown?: (string | null | undefined)[];
}) {
  const reason = step.status_reason?.trim();
  if (!reason) return null;
  if (step.status !== "failed" && step.status !== "skipped") return null;
  if (alreadyShown.some((s) => typeof s === "string" && s.trim() === reason)) return null;

  const failed = step.status === "failed";
  return (
    <div
      data-testid="step-status-reason"
      className={
        failed
          ? "rounded-lg border border-red-800/60 bg-red-950/40 px-3 py-2.5"
          : "rounded-lg border border-slate-700 bg-slate-800/50 px-3 py-2.5"
      }
    >
      <p
        className={
          failed
            ? "text-[10px] text-red-400 uppercase font-semibold tracking-wide mb-1"
            : "text-[10px] text-slate-400 uppercase font-semibold tracking-wide mb-1"
        }
      >
        {failed ? "Why it failed" : "Why it was skipped"}
      </p>
      <pre
        className={
          failed
            ? "text-xs text-red-300 whitespace-pre-wrap wrap-break-word font-mono"
            : "text-xs text-slate-300 whitespace-pre-wrap wrap-break-word font-mono"
        }
      >
        {reason}
      </pre>
    </div>
  );
}

import { effectiveStatus } from "./types";
import type { WorkflowRun, WorkflowStatus } from "./types";

/** What a run status badge shows: the run status, plus a carried-past failure. */
export type RunBadgeStatus = WorkflowStatus | "completed_with_errors";

type OutcomeFields = Pick<WorkflowRun, "status" | "interrupt_payload" | "outcome" | "failed_steps" | "steps">;

/**
 * The status a run's badge shows. `outcome` (newer backends) goes before the
 * status: a run that failed reads as failed whatever its status says, and one
 * that carried on past a failed step (`completed_with_errors`) gets its own
 * amber badge. Runs without `outcome` go by their status.
 */
export function runBadgeStatus(run: OutcomeFields): RunBadgeStatus {
  if (run.outcome === "failed") return "failed";
  if (run.outcome === "completed_with_errors") return "completed_with_errors";
  return effectiveStatus(run);
}

/** Ids of the run's failed steps: `failed_steps`, else the steps marked failed. */
export function runFailedSteps(run: Pick<WorkflowRun, "failed_steps" | "steps">): string[] {
  if (run.failed_steps) return run.failed_steps;
  return (run.steps ?? []).filter((s) => s.status === "failed").map((s) => s.id);
}

/** Badge tooltip: which steps failed, for a run that carries failures. */
export function runBadgeTitle(run: OutcomeFields): string | undefined {
  const badge = runBadgeStatus(run);
  if (badge !== "completed_with_errors" && badge !== "failed") return undefined;
  const failed = runFailedSteps(run);
  if (failed.length === 0) return undefined;
  return `Failed steps: ${failed.join(", ")}`;
}

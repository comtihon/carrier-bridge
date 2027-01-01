/** The Runs panel's rows: every workflow the person sees, with how its runs stand. */
import type { ConcurrencyLimits } from "@/lib/concurrencyApi";
import { needsDecision, type RunGroup, type WorkflowDefinition, type WorkflowRun } from "@/lib/types";

export interface RunCounts {
  running: number;
  /** For a slot, a usage limit or the workflow's turn. */
  waiting: number;
  /** Waiting for a person. */
  decision: number;
  succeeded: number;
  failed: number;
  /** Cancelled or rejected. */
  stopped: number;
}

export type RunCountKey = keyof RunCounts;

export interface WorkflowRow extends WorkflowDefinition {
  counts: RunCounts;
  /** Its runs are still there, the workflow is not: deleted, or not the caller's to see any more. */
  gone?: boolean;
}

/** Ids of the unfinished runs that wait, by workflow. */
function waitingRuns(runs: WorkflowRun[], limits: ConcurrencyLimits | null | undefined): Map<string, Set<string>> {
  const waiting = new Map<string, Set<string>>();
  const add = (workflowId: string, runId: string) => {
    const ids = waiting.get(workflowId);
    if (ids) ids.add(runId);
    else waiting.set(workflowId, new Set([runId]));
  };
  for (const run of runs) add(run.workflow_id, run.id);
  for (const limit of limits ? [...limits.workflows, ...limits.agents, ...limits.runtimes] : []) {
    for (const waiter of limit.queue) if (waiter.workflow_id && waiter.run_id) add(waiter.workflow_id, waiter.run_id);
  }
  return waiting;
}

/** `waiting`: the runs whose status says that they wait. Starred workflows first, then by name. */
export function workflowRows({ workflows, groups, waiting, limits }: {
  workflows: WorkflowDefinition[];
  groups: RunGroup[];
  waiting: WorkflowRun[];
  limits: ConcurrencyLimits | null | undefined;
}): WorkflowRow[] {
  const byWorkflow = new Map(groups.map((group) => [group.workflow_id, group]));
  const waitingIds = waitingRuns(waiting, limits);
  const counts = (id: string): RunCounts => {
    const group = byWorkflow.get(id);
    const { completed = 0, failed = 0, running: unfinished = 0 } = group?.counts ?? {};
    // The backend names three states; what is missing from its total was stopped.
    const stopped = Math.max(0, (group?.total ?? 0) - completed - failed - unfinished);
    // The two answers are of different moments: never more than there are.
    const waits = Math.min(unfinished, waitingIds.get(id)?.size ?? 0);
    const decision = Math.min(waits, waiting.filter((run) => run.workflow_id === id && needsDecision(run)).length);
    return { running: unfinished - waits, waiting: waits - decision, decision, succeeded: completed, failed, stopped };
  };
  const known = new Set(workflows.map((workflow) => workflow.id));
  const gone = groups.filter((group) => !known.has(group.workflow_id)).map((group): WorkflowRow => ({
    id: group.workflow_id, name: group.workflow_name, description: "", steps: [],
    integration: group.workflow_integration, managed_by: group.latest.workflow_managed_by,
    counts: counts(group.workflow_id), gone: true,
  }));
  return [...workflows.map((workflow) => ({ ...workflow, counts: counts(workflow.id) })), ...gone]
    .sort((a, b) => Number(!!b.starred) - Number(!!a.starred) || a.name.localeCompare(b.name));
}

/** Whether a row has runs in one of the chosen states; with none chosen every row passes. */
export function hasRunsIn(row: WorkflowRow, states: ReadonlySet<RunCountKey>): boolean {
  return states.size === 0 || [...states].some((state) => row.counts[state] > 0);
}

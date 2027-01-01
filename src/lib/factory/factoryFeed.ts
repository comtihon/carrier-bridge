/**
 * What the execution view polls: the unfinished runs of one workflow, the limits,
 * and now and then the newest finished runs. The number of requests does not
 * depend on the number of runs.
 */
import { listWorkflowRuns } from "@/lib/api";
import { listConcurrencyLimits, type ConcurrencyLimits } from "@/lib/concurrencyApi";
import type { PaginatedRunsResponse, WorkflowRun, WorkflowStatus } from "@/lib/types";

const UNFINISHED = ["running", "waiting_approval", "waiting_agent", "waiting_quota"] as const satisfies readonly WorkflowStatus[];
/** Newest first, so with more runs than this the oldest would be cut: those at work. */
const MOST_UNFINISHED = 500;
/** Enough failed runs to say where they fail; of the others the trays show only a few. */
export const FAILED_LOOKED_AT = 20;
const FINISHED_SHOWN = 5;
const FINISHED_EVERY_MS = 60_000;

const MANY_RUNS = 100;
const POLL_MS = { busy: 5_000, many: 10_000, idle: 15_000 } as const;

export interface FinishedRuns {
  succeeded: WorkflowRun[];
  succeededTotal: number;
  /** Failed and stopped (cancelled, rejected) ones, newest first. */
  failed: WorkflowRun[];
  failedTotal: number;
  readAt: number;
}

export interface FactorySnapshot {
  unfinished: WorkflowRun[];
  /** Unfinished runs beyond those read. */
  unread: number;
  finished: FinishedRuns;
  /** Null on a carrier without limits; undefined while they could not be read. */
  limits: ConcurrencyLimits | null | undefined;
  /** Runs that were in no answer this time: shown once more, then dropped. */
  missed: ReadonlySet<string>;
}

const byNewest = (a: WorkflowRun, b: WorkflowRun) => b.updated_at.localeCompare(a.updated_at);

const page = (workflowId: string, status: WorkflowStatus, limit: number): Promise<PaginatedRunsResponse> =>
  listWorkflowRuns(limit, 0, workflowId, undefined, { status });

async function readLimits(before: FactorySnapshot | undefined): Promise<FactorySnapshot["limits"]> {
  if (before?.limits === null) return null;
  // Without them the runs are still worth showing.
  return listConcurrencyLimits().catch(() => before?.limits);
}

async function readFinished(workflowId: string): Promise<FinishedRuns> {
  const [completed, failed, cancelled, rejected] = await Promise.all([
    page(workflowId, "completed", FINISHED_SHOWN), page(workflowId, "failed", FAILED_LOOKED_AT),
    page(workflowId, "cancelled", FINISHED_SHOWN), page(workflowId, "rejected", FINISHED_SHOWN),
  ]);
  return {
    succeeded: completed.runs,
    succeededTotal: completed.total,
    failed: [...failed.runs, ...cancelled.runs, ...rejected.runs].sort(byNewest),
    failedTotal: failed.total + cancelled.total + rejected.total,
    readAt: Date.now(),
  };
}

/** One poll. `before` is the answer of the last one for the same workflow. */
export async function readFactory(workflowId: string, before?: FactorySnapshot): Promise<FactorySnapshot> {
  const [limits, ...pages] = await Promise.all([
    readLimits(before), ...UNFINISHED.map((status) => page(workflowId, status, MOST_UNFINISHED)),
  ]);
  // A run can change its status between two answers and be in both.
  const live = new Map(pages.flatMap(({ runs }) => runs).map((run) => [run.id, run]));
  const gone = (before?.unfinished ?? []).filter((run) => !live.has(run.id));
  // Read after the unfinished ones: a run that ends meanwhile is here, not nowhere.
  const stale = !before || gone.length > 0 || Date.now() - before.finished.readAt >= FINISHED_EVERY_MS;
  const finished = stale ? await readFinished(workflowId) : before.finished;
  const ended = new Set([...finished.succeeded, ...finished.failed].map((run) => run.id));
  // Or it changed its status the other way round and is in none.
  const missed = gone.filter((run) => !ended.has(run.id) && !before?.missed.has(run.id));
  return {
    unfinished: [...[...live.values()].filter((run) => !ended.has(run.id)), ...missed],
    unread: pages.reduce((sum, { runs, total }) => sum + Math.max(0, total - runs.length), 0),
    finished,
    limits,
    missed: new Set(missed.map((run) => run.id)),
  };
}

/** How long to wait before the next poll. */
export function pollAfter(snapshot: FactorySnapshot | undefined): number {
  const runs = snapshot?.unfinished.length ?? 1;
  return runs === 0 ? POLL_MS.idle : runs > MANY_RUNS ? POLL_MS.many : POLL_MS.busy;
}

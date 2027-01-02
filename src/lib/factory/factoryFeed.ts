/**
 * What the execution view polls: the unfinished runs of one workflow, the limits,
 * and now and then the newest finished runs. The number of requests does not
 * depend on the number of runs, only a run that has just left is asked for by itself.
 */
import { getWorkflowRun, isApiStatus, listWorkflowRuns } from "@/lib/api";
import { listConcurrencyLimits, type ConcurrencyLimits } from "@/lib/concurrencyApi";
import { isFinishedStatus, type PaginatedRunsResponse, type WorkflowRun, type WorkflowStatus } from "@/lib/types";
import { trayOf } from "./runPlaces";

const UNFINISHED = ["running", "waiting_approval", "waiting_agent", "waiting_quota"] as const satisfies readonly WorkflowStatus[];
/** Newest first, so with more runs than this the oldest would be cut: those at work. */
const MOST_UNFINISHED = 500;
/** Enough failed runs to say where they fail; of the others the trays show only a few. */
export const FAILED_LOOKED_AT = 20;
const FINISHED_SHOWN = 5;
/** Enough to say which way most runs take, more than the tray shows. */
const SUCCEEDED_LOOKED_AT = 20;
const FINISHED_EVERY_MS = 60_000;
/** Runs asked for by themselves in one poll; the others get their turn in the next. */
const MOST_ASKED_FOR = 10;

const MANY_RUNS = 100;
const POLL_MS = { busy: 5_000, many: 10_000, idle: 15_000 } as const;

export interface FinishedRuns {
  succeeded: WorkflowRun[];
  /** Failed and stopped (cancelled, rejected) ones. Both lists: last changed first. */
  failed: WorkflowRun[];
  /** All there are, by status. */
  totals: Record<"completed" | "failed" | "cancelled" | "rejected", number>;
  /**
   * Seen to finish, but started too long ago for the backend's lists, which go
   * by the start: they stay in their tray as long as the view is open.
   */
  late: WorkflowRun[];
  readAt: number;
}

export interface FactorySnapshot {
  unfinished: WorkflowRun[];
  /** Unfinished runs beyond those read. */
  unread: number;
  finished: FinishedRuns;
  /** Null on a carrier without limits; undefined while they could not be read. */
  limits: ConcurrencyLimits | null | undefined;
}

const byLastChange = (a: WorkflowRun, b: WorkflowRun) => b.updated_at.localeCompare(a.updated_at);

const page = (workflowId: string, status: WorkflowStatus, limit: number): Promise<PaginatedRunsResponse> =>
  listWorkflowRuns(limit, 0, workflowId, undefined, { status });

async function readLimits(before: FactorySnapshot | undefined): Promise<FactorySnapshot["limits"]> {
  if (before?.limits === null) return null;
  // Without them the runs are still worth showing.
  return listConcurrencyLimits().catch(() => before?.limits);
}

async function readFinished(workflowId: string): Promise<Pick<FinishedRuns, "totals" | "readAt"> & { listed: WorkflowRun[] }> {
  const [completed, failed, cancelled, rejected] = await Promise.all([
    page(workflowId, "completed", SUCCEEDED_LOOKED_AT), page(workflowId, "failed", FAILED_LOOKED_AT),
    page(workflowId, "cancelled", FINISHED_SHOWN), page(workflowId, "rejected", FINISHED_SHOWN),
  ]);
  return {
    listed: [completed, failed, cancelled, rejected].flatMap(({ runs }) => runs),
    totals: { completed: completed.total, failed: failed.total, cancelled: cancelled.total, rejected: rejected.total },
    readAt: Date.now(),
  };
}

/** The run itself, "gone" when it was deleted, null when that could not be read. */
async function askFor(run: WorkflowRun): Promise<WorkflowRun | "gone" | null> {
  return getWorkflowRun(run.id).catch((error: unknown) => (isApiStatus(error, 404) ? "gone" : null));
}

/** Into the trays, by how they ended. */
function sorted(listed: WorkflowRun[], late: WorkflowRun[]): Pick<FinishedRuns, "succeeded" | "failed" | "late"> {
  const known = new Set(listed.map((run) => run.id));
  const others = late.filter((run) => !known.has(run.id)).sort(byLastChange).slice(0, FAILED_LOOKED_AT);
  const all = [...listed, ...others].sort(byLastChange);
  return {
    succeeded: all.filter((run) => trayOf(run) === "succeeded"),
    failed: all.filter((run) => trayOf(run) === "failed"),
    late: others,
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
  const unread = pages.reduce((sum, { runs, total }) => sum + Math.max(0, total - runs.length), 0);
  const old = before?.finished;
  // Nothing finished and nothing was started again since: the trays are as they were.
  if (old && gone.length === 0 && Date.now() - old.readAt < FINISHED_EVERY_MS
    && ![...old.succeeded, ...old.failed].some((run) => live.has(run.id))) {
    return { unfinished: [...live.values()], unread, finished: old, limits };
  }
  // Read after the unfinished ones: a run that ends meanwhile is here, not nowhere.
  const { listed, ...read } = await readFinished(workflowId);
  const ended = new Set(listed.map((run) => run.id));
  // Its status changed the other way round, or it started too long ago to be listed.
  const nowhere = gone.filter((run) => !ended.has(run.id));
  const answers = await Promise.all(nowhere.slice(0, MOST_ASKED_FOR).map(askFor));
  const found = answers.filter((answer) => answer !== null && answer !== "gone");
  // They stay where they were until it is known what became of them.
  const missed = nowhere.filter((_, i) => i >= MOST_ASKED_FOR || answers[i] === null);
  const late = [
    ...found.filter((run) => isFinishedStatus(run.status)),
    // One that was started again is at work.
    ...(old?.late ?? []).filter((run) => !live.has(run.id)),
  ];
  return {
    unfinished: [
      ...[...live.values()].filter((run) => !ended.has(run.id)),
      ...found.filter((run) => !isFinishedStatus(run.status)), ...missed,
    ],
    unread,
    finished: { ...sorted(listed, late), ...read },
    limits,
  };
}

/** How long to wait before the next poll. */
export function pollAfter(snapshot: FactorySnapshot | undefined): number {
  const runs = snapshot?.unfinished.length ?? 1;
  return runs === 0 ? POLL_MS.idle : runs > MANY_RUNS ? POLL_MS.many : POLL_MS.busy;
}

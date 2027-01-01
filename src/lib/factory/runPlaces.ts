/**
 * Where the runs of a workflow are on its graph. Pure: from the graph, the runs
 * and the concurrency limits to places. Nothing is ever dropped: a run that fits
 * nowhere on the graph is at Start or at "Steps not in this version".
 */
import type { ConcurrencyLimits, LimitWaiter } from "@/lib/concurrencyApi";
import { runFailedSteps } from "@/lib/runOutcome";
import {
  isFinishedStatus, needsDecision,
  type StepStatus, type WorkflowRun, type WorkflowStepDefinition,
} from "@/lib/types";

/** Places that are not steps. No step id can start with a space. */
export const START = " start";
export const ELSEWHERE = " elsewhere";

export type SpotState = "working" | "waiting" | "decision";

/** One place a run is at; a run in parallel branches has several. */
export interface RunSpot {
  /** Stays the same while the run moves, see `keepKeys`. */
  key: string;
  run: WorkflowRun;
  /** A step of the graph, `START` or `ELSEWHERE`. */
  station: string;
  state: SpotState;
  /** The state in words, e.g. "waits for a machine, place 2". */
  words: string;
  /** The step it is at, also one that is not on the graph; null before the first. */
  stepId: string | null;
  /** 1-based place in the queue it waits in. */
  place: number | null;
  /** Since when it holds its slot or waits for it, where a limit tells. */
  since: string | null;
}

interface QueuePlace {
  place: number;
  since: string | null;
}

interface Waits {
  /** By run: waits for the workflow's turn. */
  workflow: Map<string, QueuePlace>;
  /** By run and step. */
  agent: Map<string, QueuePlace>;
  runtime: Map<string, QueuePlace>;
  /** By run and step: since when it works with its slot. */
  working: Map<string, string>;
}

const at = (runId: string, stepId: string | null) => `${runId} ${stepId ?? ""}`;

function readWaits(limits: ConcurrencyLimits | null | undefined, workflowId: string): Waits {
  const waits: Waits = { workflow: new Map(), agent: new Map(), runtime: new Map(), working: new Map() };
  const add = (to: Map<string, QueuePlace>, key: string, { position, enqueued_at }: LimitWaiter) =>
    to.set(key, { place: position, since: enqueued_at });
  for (const limit of limits?.workflows ?? []) {
    if (limit.workflow_id !== workflowId) continue;
    for (const waiter of limit.queue) if (waiter.run_id) add(waits.workflow, waiter.run_id, waiter);
  }
  for (const kind of ["agent", "runtime"] as const) {
    for (const limit of limits?.[`${kind}s`] ?? []) {
      for (const waiter of limit.queue) if (waiter.run_id) add(waits[kind], at(waiter.run_id, waiter.step_id), waiter);
      for (const holder of limit.holders) {
        if (holder.run_id && holder.acquired_at) waits.working.set(at(holder.run_id, holder.step_id), holder.acquired_at);
      }
    }
  }
  return waits;
}

const QUOTA = "waits for the agent's usage limit";

const OPEN: ReadonlySet<StepStatus> = new Set<StepStatus>([
  "running", "waiting_approval", "waiting_clarification", "waiting_quota",
]);

const hasBegun = (run: WorkflowRun) =>
  !!run.current_step || !!run.waiting_transition || (run.steps ?? []).some((s) => !!s.status && s.status !== "pending");

/** The step that asks a person something; null when none does. */
export function askingStep(run: WorkflowRun): string | null {
  if (!needsDecision(run)) return null;
  const named = run.interrupt_payload?.step_id;
  return (typeof named === "string" && named)
    || run.steps?.find((s) => s.status === "waiting_approval" || s.status === "waiting_clarification")?.id
    || run.current_step || lastVisited(run);
}

/** For a run between two steps: the last one it was at, in the order of the workflow. */
function lastVisited(run: WorkflowRun): string | null {
  return (run.steps ?? []).filter((s) => !!s.status && s.status !== "pending").at(-1)?.id ?? null;
}

/** "Needs you", unless the backend says that the decision is somebody else's. */
function decisionWords(run: Pick<WorkflowRun, "can_approve">): string {
  return run.can_approve === false ? "Needs approval" : "Needs you";
}

type Where = Omit<RunSpot, "key" | "run" | "station">;

const waiting = (stepId: string | null, words: string, queue?: QueuePlace): Where => ({
  stepId, state: "waiting", words: queue ? `${words}, place ${queue.place}` : words,
  place: queue?.place ?? null, since: queue?.since ?? null,
});

function stepWhere(run: WorkflowRun, step: Pick<WorkflowStepDefinition, "id" | "status">, asking: string | null, waits: Waits): Where {
  const { id, status } = step;
  if (id === asking || status === "waiting_approval" || status === "waiting_clarification") {
    return { stepId: id, state: "decision", words: decisionWords(run), place: null, since: null };
  }
  if (status === "waiting_quota") return waiting(id, QUOTA);
  const key = at(run.id, id);
  // The agent's slot is taken before the machine's: who waits for the machine holds the other.
  const machine = waits.runtime.get(key);
  if (machine) return waiting(id, "waits for a machine", machine);
  const agent = waits.agent.get(key);
  if (agent) return waiting(id, "waits for the agent", agent);
  return { stepId: id, state: "working", words: "working", place: null, since: waits.working.get(key) ?? null };
}

/** The places of one unfinished run, at least one. */
function whereIs(run: WorkflowRun, waits: Waits): Where[] {
  const turn = waits.workflow.get(run.id);
  if (!hasBegun(run)) {
    const asking = askingStep(run);
    if (asking) return [stepWhere(run, { id: asking }, asking, waits)];
    if (turn) return [waiting(null, "waits for its turn", turn)];
    return [waiting(null, run.status === "waiting_quota" ? QUOTA : "starts soon")];
  }
  const asking = askingStep(run);
  const open = (run.steps ?? []).filter((s) => (s.status && OPEN.has(s.status)) || s.id === asking);
  if (open.length > 0) return open.map((step) => stepWhere(run, step, asking, waits));
  if (asking) return [stepWhere(run, { id: asking }, asking, waits)];
  if (run.waiting_transition) {
    return [{ ...waiting(run.waiting_transition.target, "waits before this step"), since: run.waiting_transition.started_at }];
  }
  const stepId = run.current_step || lastVisited(run);
  if (run.status === "waiting_quota") return [waiting(stepId, QUOTA)];
  // After an answer, say, a run that had begun queues for the workflow again.
  if (turn) return [waiting(stepId, "waits for its turn again", turn)];
  // Recorded as done: between two steps. Not recorded at all: what the run names as current is all there is.
  const done = !!run.steps?.find((s) => s.id === stepId)?.status;
  return stepId && !done
    ? [stepWhere(run, { id: stepId }, null, waits)]
    : [{ stepId, state: "working", words: "on its way to the next step", place: null, since: null }];
}

const ORDER: Record<SpotState, number> = { decision: 0, working: 1, waiting: 2 };

/** First who needs a person, then who works, then who waits, in the order of the queue; older runs first. */
function bySpot(a: RunSpot, b: RunSpot): number {
  return ORDER[a.state] - ORDER[b.state]
    || (a.place ?? Number.MAX_SAFE_INTEGER) - (b.place ?? Number.MAX_SAFE_INTEGER)
    || a.run.created_at.localeCompare(b.run.created_at)
    || a.key.localeCompare(b.key);
}

/** Every place of every unfinished run, in the order a station lists them. */
export function placeRuns({ workflowId, steps, runs, limits }: {
  workflowId: string;
  /** The steps that are on the graph. */
  steps: ReadonlySet<string>;
  runs: WorkflowRun[];
  /** Null or undefined: a carrier without limits, or not read yet. */
  limits: ConcurrencyLimits | null | undefined;
}): RunSpot[] {
  const waits = readWaits(limits, workflowId);
  return runs
    .filter((run) => !isFinishedStatus(run.status))
    .flatMap((run) => whereIs(run, waits).map((where, i): RunSpot => ({
      ...where,
      key: i === 0 ? run.id : `${run.id}#${i}`,
      run,
      station: where.stepId === null ? START : steps.has(where.stepId) ? where.stepId : ELSEWHERE,
    })))
    .sort(bySpot);
}

function spotsByRun(spots: readonly RunSpot[]): Map<string, RunSpot[]> {
  const byRun = new Map<string, RunSpot[]>();
  for (const spot of spots) {
    const same = byRun.get(spot.run.id);
    if (same) same.push(spot);
    else byRun.set(spot.run.id, [spot]);
  }
  return byRun;
}

/**
 * Keys that stay with the branch: of a run at two steps, the one that stays keeps
 * its key and the other moves on with its own. Without this a finished branch
 * would hand its key to its neighbour, and the wrong mark would move.
 */
export function keepKeys(before: readonly RunSpot[], now: readonly RunSpot[]): RunSpot[] {
  const past = spotsByRun(before);
  const keys = new Map<RunSpot, string>();
  for (const [runId, spots] of spotsByRun(now)) {
    const free = new Map((past.get(runId) ?? []).map((spot) => [spot.key, spot.stepId]));
    const moved = spots.filter((spot) => {
      const own = [...free].find(([, stepId]) => stepId === spot.stepId);
      if (!own) return true;
      keys.set(spot, own[0]);
      free.delete(own[0]);
      return false;
    });
    const used = new Set(spots.flatMap((spot) => keys.get(spot) ?? []));
    const left = [...free.keys()];
    for (const spot of moved) {
      let key = left.shift();
      for (let i = 0; key === undefined; i++) {
        const fresh = i === 0 ? runId : `${runId}#${i}`;
        if (!used.has(fresh)) key = fresh;
      }
      used.add(key);
      keys.set(spot, key);
    }
  }
  return now.map((spot) => ({ ...spot, key: keys.get(spot) ?? spot.key }));
}

export type FinishTray = "succeeded" | "failed";

/**
 * The tray at Finish; a stopped run (cancelled, rejected) lies with the failed
 * ones. A run that failed never lies with the succeeded ones, whatever its
 * status says; one that is `completed_with_errors` has reached its end.
 */
export function trayOf(run: Pick<WorkflowRun, "status" | "outcome">): FinishTray {
  return run.status === "completed" && run.outcome !== "failed" ? "succeeded" : "failed";
}

/** How many of the given runs failed at each step. */
export function failuresByStep(runs: readonly WorkflowRun[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const run of runs) {
    for (const stepId of runFailedSteps(run)) counts.set(stepId, (counts.get(stepId) ?? 0) + 1);
  }
  return counts;
}

/** What a run is called on the graph: what was asked for, in one line. */
export function runTitle(run: Pick<WorkflowRun, "id" | "user_request">): string {
  return run.user_request?.trim().split("\n")[0].trim() || `Run ${run.id.slice(0, 8)}`;
}

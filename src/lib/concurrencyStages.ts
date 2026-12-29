/**
 * The concurrency canvas: which limits it shows, where they are drawn and which
 * of them the same run passes. Pure, and the same input gives the same places,
 * so a poll moves nothing that did not change.
 */
import type { ConcurrencyLimit, ConcurrencyLimits, LimitEntry, LimitKind } from "./concurrencyApi";
import { agentDisplayName, formatSpan } from "./runners";

export const STAGE_ORDER: LimitKind[] = ["workflow", "agent", "runtime"];

export function limitsOf(limits: ConcurrencyLimits, kind: LimitKind): ConcurrencyLimit[] {
  return (kind === "workflow" ? limits.workflows : kind === "agent" ? limits.agents : limits.runtimes) ?? [];
}

/** "Codex on build-box"; a workflow or agent by its name. */
export function limitLabel(limit: ConcurrencyLimit): string {
  if (limit.kind !== "runtime") return limit.name || limit.workflow_id || limit.agent_id || limit.key;
  const machine = limit.runner_name || limit.name || limit.runner_id || "a machine";
  return `${limit.acp_agent ? agentDisplayName(limit.acp_agent) : "Default agent"} on ${machine}`;
}

export function isBusy(limit: ConcurrencyLimit): boolean {
  return limit.used > 0 || limit.queue.length > 0;
}

/** "3h 5m" since a moment; null for one that is not known. */
export function spanSince(iso: string | null | undefined, now: number): string | null {
  const at = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(at) ? null : formatSpan(now - at);
}

export function entryName(entry: LimitEntry): string {
  return entry.hidden || !entry.run_id ? "private run" : entry.workflow_name || entry.workflow_id || entry.run_id;
}

export const POOL_WIDTH = 420;
export const ROW_HEIGHT = 24;
export const STAGE_HEIGHT = 52;
/** Rows of a pool before "show all". */
export const ROWS_SHOWN = 6;
const POOL_CHROME = 92;
const COLUMN_GAP = 90;
const POOL_GAP = 28;

export interface PlacedPool {
  limit: ConcurrencyLimit;
  expanded: boolean;
  x: number;
  y: number;
  height: number;
}

export interface PlacedStage {
  kind: LimitKind;
  x: number;
  pools: PlacedPool[];
}

/** One column for each stage that has something to show, in the order runs pass them. */
export function placeStages(
  limits: ConcurrencyLimits,
  { onlyBusy = false, expanded = [] }: { onlyBusy?: boolean; expanded?: string[] } = {},
): PlacedStage[] {
  return STAGE_ORDER
    .map((kind) => ({ kind, shown: limitsOf(limits, kind).filter((limit) => !onlyBusy || isBusy(limit)) }))
    .filter(({ shown }) => shown.length > 0)
    .map(({ kind, shown }, column) => {
      const x = column * (POOL_WIDTH + COLUMN_GAP);
      let y = STAGE_HEIGHT + POOL_GAP;
      const pools = shown.map((limit) => {
        const isExpanded = expanded.includes(limit.key);
        const longest = Math.max(1, limit.holders.length, limit.queue.length);
        // One more row for the "show all" button.
        const rows = longest > ROWS_SHOWN ? (isExpanded ? longest : ROWS_SHOWN) + 1 : longest;
        const pool = { limit, expanded: isExpanded, x, y, height: POOL_CHROME + rows * ROW_HEIGHT };
        y += pool.height + POOL_GAP;
        return pool;
      });
      return { kind, x, pools };
    });
}

export interface PoolLink {
  from: string;
  to: string;
  runs: number;
}

/** Pools of different stages that hold or queue the same run. */
export function poolLinks(stages: PlacedStage[]): PoolLink[] {
  const passed = new Map<string, string>();
  const links = new Map<string, PoolLink>();
  for (const { pools } of stages) {
    const here = new Map<string, string[]>();
    for (const { limit } of pools) {
      const runs = new Set([...limit.holders, ...limit.queue].flatMap((e) => (e.hidden || !e.run_id ? [] : [e.run_id])));
      for (const run of runs) here.set(run, [...(here.get(run) ?? []), limit.key]);
    }
    for (const [run, keys] of here) {
      const from = passed.get(run);
      if (from !== undefined) {
        for (const to of keys) {
          const id = `${from}>${to}`;
          links.set(id, { from, to, runs: (links.get(id)?.runs ?? 0) + 1 });
        }
      }
      passed.set(run, keys[0]);
    }
  }
  return [...links.values()];
}

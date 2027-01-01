"use client";

import { useMemo } from "react";
import useSWR from "swr";
import { fetchWorkflows, listRunGroups, listWorkflowRuns } from "@/lib/api";
import { listConcurrencyLimits } from "@/lib/concurrencyApi";
import { workflowRows, type WorkflowRow } from "@/lib/factory/workflowCounts";
import type { RunGroup, WorkflowDefinition, WorkflowRun } from "@/lib/types";

/** First part of the cache key of the counts, for whoever knows that they changed. */
export const RUN_COUNTS_KEY = "workflow-run-counts";

const COUNTS_POLL_MS = 10_000;
const LIST_POLL_MS = 60_000;
/** The most the backend gives at once. */
const GROUPS_PAGE = 100;
const MOST_WAITING = 200;

/**
 * Runs that wait for somebody's approval or answer, of every workflow the caller
 * sees. Without those whose agent asks something while the run goes on: no list
 * tells that yet, neither here nor on the graph.
 */
export function useWaitingRuns(includeSystem: boolean): WorkflowRun[] {
  const { data } = useSWR(
    ["runs-waiting-for-a-person", includeSystem],
    () => listWorkflowRuns(MOST_WAITING, 0, undefined, undefined, { status: "waiting_approval", includeSystem }),
    { refreshInterval: COUNTS_POLL_MS, revalidateOnFocus: false, keepPreviousData: true },
  );
  return useMemo(() => data?.runs ?? [], [data]);
}

/** Every page of the groups: one request for a hundred workflows with runs. */
async function readGroups(includeSystem: boolean): Promise<RunGroup[]> {
  const first = await listRunGroups(GROUPS_PAGE, 0, undefined, { includeSystem });
  const offsets = Array.from({ length: Math.max(0, Math.ceil(first.total / GROUPS_PAGE) - 1) }, (_, i) => (i + 1) * GROUPS_PAGE);
  const rest = await Promise.all(offsets.map((offset) => listRunGroups(GROUPS_PAGE, offset, undefined, { includeSystem })));
  return [first, ...rest].flatMap(({ groups }) => groups);
}

/**
 * Every workflow the caller sees with how its runs stand. `changed` reads the
 * list again at once (a star, a new workflow); the counts follow by themselves.
 */
export function useWorkflowRows({ includeSystem, waitingForPerson, changed }: {
  includeSystem: boolean;
  waitingForPerson: WorkflowRun[];
  changed: number;
}): { rows: WorkflowRow[]; /** False while the counts of the rows are not known. */ counted: boolean; loading: boolean; error: unknown } {
  const list = useSWR<WorkflowDefinition[], unknown>(
    ["workflows-with-runs", includeSystem, changed], () => fetchWorkflows(null, { includeSystem }),
    { refreshInterval: LIST_POLL_MS, revalidateOnFocus: false, keepPreviousData: true },
  );
  const counts = useSWR([RUN_COUNTS_KEY, includeSystem], async () => {
    const [groups, quota, limits] = await Promise.all([
      readGroups(includeSystem),
      listWorkflowRuns(MOST_WAITING, 0, undefined, undefined, { status: "waiting_quota", includeSystem }),
      // Without them a queued run counts as running, as the backend counts it.
      listConcurrencyLimits().catch(() => null),
    ]);
    return { groups, quota: quota.runs, limits };
  }, { refreshInterval: COUNTS_POLL_MS, revalidateOnFocus: false, keepPreviousData: true });

  const rows = useMemo(() => (list.data ? workflowRows({
    workflows: list.data,
    groups: counts.data?.groups ?? [],
    waiting: [...waitingForPerson, ...(counts.data?.quota ?? [])],
    limits: counts.data?.limits,
  }) : []), [list.data, counts.data, waitingForPerson]);
  return { rows, counted: !!counts.data, loading: list.isLoading || counts.isLoading, error: list.error ?? (counts.error as unknown) };
}

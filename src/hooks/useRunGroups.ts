"use client";

import useSWR from "swr";
import { listRunGroups, listWorkflowRuns } from "@/lib/api";
import type { PaginatedRunGroupsResponse, PaginatedRunsResponse } from "@/lib/types";

/** Same cadence as the flat run list: runs move by the second, lists by the ten. */
export const RUN_GROUPS_POLL_MS = 10_000;
/** Runs shown when a group is unwrapped, per page. */
export const GROUP_RUNS_PAGE = 10;

/** One page of runs grouped by workflow. */
export function useRunGroups(page: number, pageSize: number, excludeWorkflowIds: string[], includeSystem = true) {
  const offset = page * pageSize;
  const { data, error, isLoading } = useSWR<PaginatedRunGroupsResponse>(
    ["/workflows/runs/groups", offset, pageSize, excludeWorkflowIds.join(","), includeSystem],
    () => listRunGroups(pageSize, offset, excludeWorkflowIds.length ? excludeWorkflowIds : undefined, { includeSystem }),
    { refreshInterval: RUN_GROUPS_POLL_MS, revalidateOnFocus: false, keepPreviousData: true },
  );
  return { groups: data?.groups ?? [], total: data?.total ?? 0, error, isLoading };
}

/** One page (of {@link GROUP_RUNS_PAGE}) of one workflow's runs; `null` workflow fetches nothing. */
export function useGroupRuns(workflowId: string | null, page: number) {
  const offset = page * GROUP_RUNS_PAGE;
  const { data, error, isLoading } = useSWR<PaginatedRunsResponse>(
    workflowId ? ["/workflows/runs", workflowId, offset] : null,
    () => listWorkflowRuns(GROUP_RUNS_PAGE, offset, workflowId ?? undefined),
    { refreshInterval: RUN_GROUPS_POLL_MS, revalidateOnFocus: false, keepPreviousData: true },
  );
  return { runs: data?.runs ?? [], total: data?.total ?? 0, error, isLoading };
}

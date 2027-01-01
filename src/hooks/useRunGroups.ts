"use client";

import useSWR from "swr";
import { listRunGroups } from "@/lib/api";
import type { PaginatedRunGroupsResponse } from "@/lib/types";

/** Same cadence as the flat run list: runs move by the second, lists by the ten. */
export const RUN_GROUPS_POLL_MS = 10_000;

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

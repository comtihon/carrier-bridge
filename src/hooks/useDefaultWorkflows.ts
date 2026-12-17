"use client";

import useSWR from "swr";
import { listDefaultWorkflows } from "@/lib/api";
import type { DefaultWorkflowEntry } from "@/lib/types";

/** An integration's default workflows for one brain scope (global, or a team's), one SWR key each. */
export function useDefaultWorkflows(integration: string, teamId?: string | null) {
  const { data, error, isLoading, mutate } = useSWR<DefaultWorkflowEntry[]>(
    `/integrations/${integration}/default-workflows${teamId ? `?team_id=${teamId}` : ""}`,
    () => listDefaultWorkflows(integration, teamId),
    { revalidateOnFocus: false, shouldRetryOnError: false },
  );
  return { entries: data ?? null, error: error as unknown, isLoading, reload: mutate };
}

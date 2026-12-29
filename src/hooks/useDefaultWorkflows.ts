"use client";

import useSWR, { useSWRConfig } from "swr";
import { listDefaultWorkflows } from "@/lib/api";
import type { DefaultWorkflowEntry } from "@/lib/types";

/** An integration's default workflows for one brain scope (global, or a team's), one SWR key each. */
export function useDefaultWorkflows(integration: string, teamId?: string | null) {
  const path = `/integrations/${integration}/default-workflows`;
  const { mutate } = useSWRConfig();
  const { data, error, isLoading } = useSWR<DefaultWorkflowEntry[]>(
    `${path}${teamId ? `?team_id=${teamId}` : ""}`,
    () => listDefaultWorkflows(integration, teamId),
    { revalidateOnFocus: false, shouldRetryOnError: false },
  );
  // Of every brain: a per-server workflow is in the lists of all brains on its server.
  const reload = () => mutate((key) => typeof key === "string" && key.startsWith(path));
  return { entries: data ?? null, error: error as unknown, isLoading, reload };
}

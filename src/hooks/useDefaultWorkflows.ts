"use client";

import useSWR from "swr";
import { listDefaultWorkflows } from "@/lib/api";
import type { DefaultWorkflowEntry } from "@/lib/types";

/** An integration's default workflows, one SWR key per integration. */
export function useDefaultWorkflows(integration: string) {
  const { data, error, isLoading, mutate } = useSWR<DefaultWorkflowEntry[]>(
    `/integrations/${integration}/default-workflows`,
    () => listDefaultWorkflows(integration),
    { revalidateOnFocus: false, shouldRetryOnError: false },
  );
  return { entries: data ?? null, error: error as unknown, isLoading, reload: mutate };
}

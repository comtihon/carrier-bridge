"use client";

import useSWR from "swr";
import { getWorkflowRun } from "@/lib/api";
import { isFinishedStatus, type WorkflowRun } from "@/lib/types";

const POLL_INTERVAL_MS = 3_000;

/** One run in full, read again while it is not finished. `refresh` also takes the run an answer returned. */
export function useWorkflowRun(runId: string | null) {
  const { data, error, mutate } = useSWR<WorkflowRun, unknown>(runId && ["workflow-run", runId], () => getWorkflowRun(runId ?? ""), {
    refreshInterval: (run) => (run && isFinishedStatus(run.status) ? 0 : POLL_INTERVAL_MS),
    revalidateOnFocus: false,
  });
  return { run: data, error, refresh: mutate };
}

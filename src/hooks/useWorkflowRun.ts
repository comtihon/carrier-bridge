"use client";

import useSWR from "swr";
import { getWorkflowRun, isApiStatus } from "@/lib/api";
import { isFinishedStatus, type WorkflowRun } from "@/lib/types";

const POLL_INTERVAL_MS = 3_000;

/** Out here: SWR begins its wait anew with each new function, and never ends it for who renders often. */
const pollAfter = (run?: WorkflowRun) => (run && isFinishedStatus(run.status) ? 0 : POLL_INTERVAL_MS);

/** One run in full, read again while it is not finished. `refresh` also takes the run an answer returned. */
export function useWorkflowRun(runId: string | null) {
  const { data, error, mutate } = useSWR<WorkflowRun, unknown>(runId && ["workflow-run", runId], () => getWorkflowRun(runId ?? ""), {
    refreshInterval: pollAfter,
    revalidateOnFocus: false,
    // A deleted run does not come back.
    shouldRetryOnError: (err) => !isApiStatus(err, 404),
  });
  return { run: data, error, refresh: mutate };
}

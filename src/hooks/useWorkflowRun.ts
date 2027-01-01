"use client";

import { useState } from "react";
import useSWR from "swr";
import { getWorkflowRun, isApiStatus } from "@/lib/api";
import { isFinishedStatus, type WorkflowRun } from "@/lib/types";

const POLL_INTERVAL_MS = 3_000;

/** One run in full, read again while it is not finished. `refresh` also takes the run an answer returned. */
export function useWorkflowRun(runId: string | null) {
  // The interval is a number that changes only with the run. SWR takes up
  // polling it has ended only for another value, as after a retry, and begins
  // its wait anew with each new function, which a dialog that renders often
  // would never let end.
  const [isFinished, setIsFinished] = useState(false);
  const { data, error, mutate } = useSWR<WorkflowRun, unknown>(runId && ["workflow-run", runId], () => getWorkflowRun(runId ?? ""), {
    refreshInterval: isFinished ? 0 : POLL_INTERVAL_MS,
    revalidateOnFocus: false,
    // A deleted run does not come back.
    shouldRetryOnError: (err) => !isApiStatus(err, 404),
  });
  const isFinishedNow = !!data && isFinishedStatus(data.status);
  if (isFinishedNow !== isFinished) setIsFinished(isFinishedNow);
  return { run: data, error, refresh: mutate };
}

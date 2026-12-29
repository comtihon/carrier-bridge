"use client";

import { useRef, useState } from "react";
import useSWR from "swr";
import { brainsAfter, getGbrainServerJobs, saveGbrainServerJob, type BrainChange, type GbrainServerJobs } from "@/lib/gbrainJobsApi";

/**
 * The server-wide jobs, with each click saved at once. The API takes a job's
 * whole list and answers with all jobs, so saves run one after the other, each
 * on top of the previous answer: neither a quick second click nor a late
 * answer undoes another change.
 */
export function useGbrainServerJobs() {
  const { data, error, mutate } = useSWR<GbrainServerJobs>(
    "/integrations/gbrain/server-jobs", getGbrainServerJobs, { revalidateOnFocus: false, shouldRetryOnError: false },
  );
  const [waiting, setWaiting] = useState<BrainChange[]>([]);
  const [failed, setFailed] = useState<Array<{ change: BrainChange; message: string }>>([]);
  const queue = useRef<Promise<void>>(Promise.resolve());

  async function save(change: BrainChange) {
    try {
      await mutate(async (current) => {
        const job = current?.jobs.find((j) => j.key === change.job);
        if (!job) throw new Error("This job is not there any more");
        return saveGbrainServerJob(job.key, brainsAfter(job, [change]));
      }, { revalidate: false });
    } catch (err) {
      setFailed((all) => [...all, { change, message: err instanceof Error ? err.message : "Save failed" }]);
      // The list may be out of date (a brain was removed): do not base the next save on it.
      await mutate();
    } finally {
      setWaiting((all) => all.filter((c) => c !== change));
    }
  }

  function change(next: BrainChange) {
    // Failures of clicks made together stay until the next click after them.
    if (!waiting.some((c) => c.job === next.job)) setFailed((all) => all.filter((f) => f.change.job !== next.job));
    setWaiting((all) => [...all, next]);
    queue.current = queue.current.then(() => save(next));
  }

  return { data: data ?? null, error: error as unknown, waiting, failed, change, reload: mutate };
}

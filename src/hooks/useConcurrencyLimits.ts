"use client";

import { useEffect, useState } from "react";
import useSWR from "swr";
import { listConcurrencyLimits, type ConcurrencyLimits } from "@/lib/concurrencyApi";

export const LIMITS_POLL_MS = 4_000;

/**
 * Every limit with its live slots and queue. `limits` is undefined while
 * loading and null on a carrier without `/concurrency/limits`. `live` polls
 * while the page is visible; without it the list is only read.
 */
export function useConcurrencyLimits({ live }: { live: boolean }) {
  const { data, error, mutate } = useSWR<ConcurrencyLimits | null>("/concurrency/limits", listConcurrencyLimits, {
    revalidateOnFocus: live,
    shouldRetryOnError: live,
    refreshInterval: (latest) => (live && latest !== null ? LIMITS_POLL_MS : 0),
  });
  return { limits: data, error: error as Error | undefined, reload: mutate };
}

/** The time, moving on while the answers stay the same: how long a run waits changes with it. */
export function useNow(everyMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  return now;
}

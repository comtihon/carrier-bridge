"use client";

import useSWR from "swr";
import { listWaitingApprovals } from "@/lib/listsApi";
import { useCurrentUser } from "@/components/Visibility";

/** What waits for this user, kept fresh as the Approvals panel does. Asks nothing for who may answer nothing. */
export function useWaitingApprovals() {
  const level = useCurrentUser()?.approvals;
  const { data, isLoading } = useSWR(
    level === "none" ? null : ["/approvals/waiting", level !== undefined],
    ([, withRuns]) => listWaitingApprovals(withRuns as boolean),
    { refreshInterval: 15_000, keepPreviousData: true },
  );
  return { waiting: data ?? null, isLoading, allowed: level !== "none" };
}

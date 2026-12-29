"use client";

import useSWR from "swr";
import type { PanelId } from "@/components/panels/dock";
import { useScreenState } from "@/components/shell/nav";
import { isApiStatus } from "@/lib/api";
import { DEFAULT_PERIOD, type Period, type StatsHead } from "@/lib/statistics";
import { getStatistics } from "@/lib/statisticsApi";
import { useSystemItemsShown } from "./useSystemItemsShown";

/** "Active now" and the last hour stay roughly true while a screen is open. */
const REFRESH_MS = 60_000;

/** One statistics answer; `path` null asks nothing. The last answer stays while the next one loads. */
export function useStatistics<T extends StatsHead>(path: string | null, period: Period, includeSystem = true) {
  const { data, error, isLoading } = useSWR<T, Error>(
    path === null ? null : ["/statistics", path, period, includeSystem],
    () => getStatistics<T>(path ?? "", period, includeSystem),
    {
      refreshInterval: REFRESH_MS,
      revalidateOnFocus: false,
      keepPreviousData: true,
      shouldRetryOnError: (err) => !isApiStatus(err, 404),
    },
  );
  return {
    data,
    error: error?.message ?? null,
    /** An older backend without statistics, or something the caller may not see. */
    missing: isApiStatus(error, 404),
    stale: isLoading && data !== undefined,
  };
}

/** The same for a panel's main screen, with its period and its system-items toggle. */
export function usePanelStatistics<T extends StatsHead>(panel: PanelId, path: string | null) {
  const [period, setPeriod] = useScreenState<Period>(`${panel}.period`, DEFAULT_PERIOD);
  return { ...useStatistics<T>(path, period, useSystemItemsShown(panel)), period, setPeriod };
}

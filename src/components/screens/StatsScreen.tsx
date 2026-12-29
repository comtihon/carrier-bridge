"use client";

import { Loader2 } from "lucide-react";
import type { usePanelStatistics } from "@/hooks/useStatistics";
import type { StatsHead } from "@/lib/statistics";
import type { PanelId } from "../panels/dock";
import { EmptyPanelScreen } from "../shell/EmptyPanelScreen";
import { StatsFrame } from "../stats/StatsFrame";

/**
 * A main screen made of one statistics answer: the short empty state where the
 * backend has no statistics, a spinner until the first answer, then `children`.
 */
export function StatsScreen<T extends StatsHead>({ panel, stats, since, title, actions, fill, children }: {
  panel: PanelId;
  stats: ReturnType<typeof usePanelStatistics<T>>;
  /** Where the counting began, when that is not `recorded_since`. */
  since?: (data: T) => string | null;
  title?: string;
  actions?: React.ReactNode;
  fill?: boolean;
  children: (data: T) => React.ReactNode;
}) {
  const { data, error, missing, stale, period, setPeriod } = stats;
  if (missing) return <EmptyPanelScreen panel={panel} />;
  return (
    <StatsFrame panel={panel} title={title} period={period} onPeriod={setPeriod} error={error} stale={stale} actions={actions}
      fill={fill} head={data && (since ? { ...data, recorded_since: since(data) } : data)}>
      {data ? children(data) : !error && <Loader2 aria-label="Loading" className="mx-auto mt-16 h-5 w-5 animate-spin text-slate-500" />}
    </StatsFrame>
  );
}

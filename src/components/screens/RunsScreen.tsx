"use client";

import { Plus } from "lucide-react";
import { usePanelStatistics } from "@/hooks/useStatistics";
import { formatCount, formatSeconds, recordedLate } from "@/lib/statistics";
import { statName, type RunStats, type RunTotals } from "@/lib/statisticsApi";
import type { PanelScreenProps } from "../shell/EmptyPanelScreen";
import { useShellNav } from "../shell/nav";
import { OutcomeChart } from "../stats/OutcomeChart";
import { RankedBars } from "../stats/RankedBars";
import { StatTiles, type StatTileProps } from "../stats/StatTiles";
import { StatsScreen } from "./StatsScreen";

const percent = (part: number, all: number) => `${Math.round((part / all) * 100)}%`;

/** Runs, how they ended, and how long they took. */
export function runTiles(totals: RunTotals): StatTileProps[] {
  const { runs, succeeded, failed, cancelled, rejected, average_seconds: average } = totals;
  const stopped = [cancelled > 0 && `${formatCount(cancelled)} cancelled`, rejected > 0 && `${formatCount(rejected)} rejected`];
  return [
    { label: "Runs", value: formatCount(runs), note: stopped.filter(Boolean).join(", ") || undefined },
    { label: "Succeeded", value: formatCount(succeeded), note: runs > 0 ? percent(succeeded, runs) : undefined },
    { label: "Failed", value: formatCount(failed), note: runs > 0 ? percent(failed, runs) : undefined },
    { label: "Average duration", value: average === null ? "–" : formatSeconds(average) },
  ];
}

/** How the runs went, and which workflows used the most tokens. */
export function RunsScreen({ panel }: PanelScreenProps) {
  const nav = useShellNav();
  const stats = usePanelStatistics<RunStats>(panel, "runs");
  return (
    <StatsScreen panel={panel} stats={stats} since={(data) => data.runs_since}
      actions={
        <button type="button" onClick={() => nav.newItem("run")}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-semibold transition-colors">
          <Plus className="w-3 h-3" />New run
        </button>
      }>
      {(data) => {
        const since = recordedLate(data);
        return (
          <>
            <StatTiles tiles={[
              { label: "Active now", value: formatCount(data.active_now) },
              ...runTiles(data.totals),
              // Tokens may have been counted for a shorter time than runs.
              { label: "Tokens", value: formatCount(data.tokens.total), note: since ? `since ${since}` : undefined },
            ]} />
            <div className="grid gap-4 items-start xl:grid-cols-2">
              <OutcomeChart title="Runs over time" series={data.series} bucket={data.bucket} />
              <RankedBars title="Tokens per workflow, top 10" empty="No workflow used tokens in this period."
                items={data.tokens_by_workflow.filter((w) => w.tokens.total > 0).map((w) => ({
                  id: w.id, label: statName(w), value: w.tokens.total, text: formatCount(w.tokens.total),
                  note: `${formatCount(w.runs)} ${w.runs === 1 ? "run" : "runs"}`,
                  onOpen: w.deleted ? undefined : () => nav.openItem({ kind: "workflow", id: w.id }),
                }))} />
            </div>
          </>
        );
      }}
    </StatsScreen>
  );
}

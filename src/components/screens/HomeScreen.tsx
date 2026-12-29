"use client";

import { Loader2 } from "lucide-react";
import { useStatistics } from "@/hooks/useStatistics";
import { formatCount, type Period } from "@/lib/statistics";
import { statName, type AgentStats, type RunStats } from "@/lib/statisticsApi";
import { useShellNav } from "../shell/nav";
import { RankedBars } from "../stats/RankedBars";
import { StatTiles } from "../stats/StatTiles";
import { SinceNote } from "../stats/StatsFrame";

const PERIOD: Period = "24h";
const TOP = 5;
const plural = (n: number, one: string) => `${formatCount(n)} ${n === 1 ? one : `${one}s`}`;

/**
 * The main area while no panel is open: the last 24 hours at a glance.
 * Workflows that come with carrier or an integration count too: they can be the
 * most expensive ones.
 */
export function HomeScreen() {
  const nav = useShellNav();
  const runs = useStatistics<RunStats>(`runs?top=${TOP}`, PERIOD);
  const agents = useStatistics<AgentStats>("agents", PERIOD);
  const hint = <p className="text-xs text-slate-500">Open a panel on the left to start.</p>;

  if (runs.missing) return <div className="flex-1 flex items-center justify-center px-8 text-center">{hint}</div>;
  const errors = [...new Set([runs.error, agents.missing ? null : agents.error])].filter((e) => e !== null);
  const { data } = runs;
  const used = (agents.data?.agents ?? []).filter((a) => a.steps > 0).sort((a, b) => b.steps - a.steps).slice(0, TOP);
  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4 space-y-4" data-testid="screen-home">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-sm font-bold text-white">Last 24 hours</h2>
        {data && <SinceNote head={data} />}
        <span className="flex-1" />
        {hint}
      </header>
      {errors.map((e) => <p key={e} role="alert" className="text-xs text-red-400">{e}</p>)}
      {!data && !runs.error && <Loader2 aria-label="Loading" className="mx-auto mt-16 h-5 w-5 animate-spin text-slate-500" />}
      {data && (
        <StatTiles tiles={[
          { label: "Workflows run", value: formatCount(data.totals.runs),
            note: `${formatCount(data.totals.succeeded)} succeeded, ${formatCount(data.totals.failed)} failed` },
          { label: "Tokens used", value: formatCount(data.tokens.total),
            note: `${formatCount(data.tokens.input)} in, ${formatCount(data.tokens.output)} out` },
        ]} />
      )}
      <div className="grid gap-4 items-start xl:grid-cols-2">
        {data && (
          <RankedBars title="Most expensive workflows, by tokens" empty="No workflow used tokens in the last 24 hours."
            items={data.tokens_by_workflow.filter((w) => w.tokens.total > 0).slice(0, TOP).map((w) => ({
              id: w.id, label: statName(w), value: w.tokens.total, text: formatCount(w.tokens.total), note: plural(w.runs, "run"),
              onOpen: w.deleted ? undefined : () => nav.openItem({ kind: "workflow", id: w.id }),
            }))} />
        )}
        {agents.data && (
          <RankedBars title="Most used agents, by steps" empty="No agent worked in the last 24 hours."
            items={used.map((a) => ({
              id: a.id, label: statName(a), value: a.steps, text: formatCount(a.steps), note: plural(a.tokens.total, "token"),
              onOpen: a.deleted ? undefined : () => nav.openItem({ kind: "agent", id: a.id }),
            }))} />
        )}
      </div>
    </div>
  );
}

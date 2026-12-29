"use client";

import { usePanelStatistics } from "@/hooks/useStatistics";
import { formatCount } from "@/lib/statistics";
import { statName, type AgentStats } from "@/lib/statisticsApi";
import type { PanelScreenProps } from "../shell/EmptyPanelScreen";
import { useShellNav } from "../shell/nav";
import { RankedBars, type RankedBar } from "../stats/RankedBars";
import { StatTiles } from "../stats/StatTiles";
import { StatsScreen } from "./StatsScreen";

type Agent = AgentStats["agents"][number];

/** Tokens per agent, workflows per agent, and who is at work right now. */
export function AgentsScreen({ panel }: PanelScreenProps) {
  const nav = useShellNav();
  const stats = usePanelStatistics<AgentStats>(panel, "agents");

  const bars = (agents: Agent[], value: (a: Agent) => number, note?: (a: Agent) => string | undefined): RankedBar[] =>
    // Agents without any are left out: a list of zeros ranks nothing.
    agents.filter((a) => value(a) > 0).sort((a, b) => value(b) - value(a)).map((a) => ({
      id: a.id, label: statName(a), value: value(a), text: formatCount(value(a)), note: note?.(a),
      onOpen: a.deleted ? undefined : () => nav.openItem({ kind: "agent", id: a.id }),
    }));

  return (
    <StatsScreen panel={panel} stats={stats}>
      {({ agents, tokens, active_now }) => {
        const unnamed = tokens.total - agents.reduce((n, a) => n + a.tokens.total, 0);
        return (
          <>
            <StatTiles tiles={[
              { label: "Active now", value: formatCount(active_now), note: "agent steps at work" },
              {
                label: "Tokens", value: formatCount(tokens.total),
                note: unnamed > 0 ? `${formatCount(unnamed)} by agents not listed here`
                  : `${formatCount(tokens.input)} in, ${formatCount(tokens.output)} out`,
              },
              { label: "Steps", value: formatCount(agents.reduce((n, a) => n + a.steps, 0)),
                note: `${formatCount(agents.reduce((n, a) => n + a.failed, 0))} failed` },
              { label: "Agents", value: formatCount(agents.filter((a) => !a.deleted).length),
                note: `${formatCount(agents.filter((a) => a.steps > 0).length)} used in this period` },
            ]} />
            <div className="grid gap-4 items-start xl:grid-cols-2">
              <RankedBars title="Tokens per agent" empty="No agent used tokens in this period."
                items={bars(agents, (a) => a.tokens.total, (a) => `${formatCount(a.steps)} ${a.steps === 1 ? "step" : "steps"}`)} />
              <div className="space-y-4 min-w-0">
                <RankedBars title="Workflows per agent" empty="No workflow uses an agent." items={bars(agents, (a) => a.workflows)} />
                <RankedBars title="Active now" empty="No agent is working right now." items={bars(agents, (a) => a.active_now)} />
              </div>
            </div>
          </>
        );
      }}
    </StatsScreen>
  );
}

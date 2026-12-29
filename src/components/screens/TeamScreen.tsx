"use client";

import { Loader2 } from "lucide-react";
import { useStatistics } from "@/hooks/useStatistics";
import { useVisibleResources, useVisibleTeams } from "@/hooks/useTeamPage";
import { isSuperAdmin, type Team } from "@/lib/api";
import { DEFAULT_PERIOD, formatCount, type Period } from "@/lib/statistics";
import { statName, type TeamStats } from "@/lib/statisticsApi";
import { resourcesOfTeam } from "@/lib/teamResources";
import { useCurrentUser } from "../Visibility";
import { EmptyPanelScreen, type PanelScreenProps } from "../shell/EmptyPanelScreen";
import { useScreenState, useShellNav } from "../shell/nav";
import { RankedBars } from "../stats/RankedBars";
import { StatTiles } from "../stats/StatTiles";
import { StatsFrame } from "../stats/StatsFrame";
import { ItemList } from "./ItemList";
import { runTiles } from "./RunsScreen";

/** Which team the page shows; unset, the user's own. */
export const TEAM_KEY = "teams.team";

/** The user's team: who is in it, what it shares, and how much it uses. */
export function TeamScreen({ panel }: PanelScreenProps) {
  const me = useCurrentUser();
  const { teams, error } = useVisibleTeams();
  const [chosen, setChosen] = useScreenState<string | null>(TEAM_KEY, null);
  const team = teams?.find((t) => t.id === (chosen ?? me?.team?.id)) ?? teams?.[0];

  if (error) return <p role="alert" className="p-6 text-xs text-red-400">{error}</p>;
  if (!teams) return <Loader2 aria-label="Loading" className="mx-auto mt-16 h-5 w-5 animate-spin text-slate-500" />;
  if (!team) return <EmptyPanelScreen panel={panel} />;
  return (
    // Keyed: the numbers of one team must not stand under the name of the next.
    <TeamPage key={team.id} panel={panel} team={team} mySub={me?.sub ?? null}
      switcher={isSuperAdmin(me) && teams.length > 1 && (
        <select aria-label="Team" value={team.id} onChange={(e) => setChosen(e.target.value)}
          className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-xs text-slate-200 focus:border-emerald-500 focus:outline-hidden">
          {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      )} />
  );
}

function TeamPage({ panel, team, mySub, switcher }: {
  panel: PanelScreenProps["panel"];
  team: Team;
  mySub: string | null;
  switcher: React.ReactNode;
}) {
  const nav = useShellNav();
  const [period, setPeriod] = useScreenState<Period>("teams.period", DEFAULT_PERIOD);
  const { data, error, missing, stale } = useStatistics<TeamStats>(`teams/${encodeURIComponent(team.id)}`, period);
  const all = useVisibleResources();
  const shared = all && resourcesOfTeam(all, team.id);

  const lists = (
    <div className="gap-4 md:columns-2 2xl:columns-3 *:mb-4 *:break-inside-avoid">
      <ItemList title="Teammates" empty="Nobody is in this team yet." items={team.members.map((m) => ({
        id: m.sub, label: `${m.name || m.email || m.sub}${m.sub === mySub ? " (you)" : ""}`, note: m.role === "admin" ? "admin" : undefined,
      }))} />
      {shared ? (
        <>
          <ItemList title="Agents" empty="No agent is shared with the team."
            items={shared.agents.map((a) => ({ id: a.id, label: a.name || a.id, onOpen: () => nav.openItem({ kind: "agent", id: a.id }) }))} />
          <ItemList title="Workflows" empty="No workflow is shared with the team."
            items={shared.workflows.map((w) => ({
              id: w.id, label: w.name || w.id, note: w.enabled === false ? "disabled" : undefined,
              onOpen: () => nav.openItem({ kind: "workflow", id: w.id }),
            }))} />
          <ItemList title="Library" empty="No script is shared with the team."
            items={shared.scripts.map((s) => ({ id: s.id, label: s.name || s.id, onOpen: () => nav.openItem({ kind: "script", id: s.id }) }))} />
          <ItemList title="Events" empty="No event starts a workflow of the team."
            items={shared.events.map((e) => ({ id: e.id, label: e.name || e.id, onOpen: () => nav.openItem({ kind: "event", id: e.id }) }))} />
        </>
      ) : <Loader2 aria-label="Loading what the team shares" className="m-4 h-4 w-4 animate-spin text-slate-500" />}
    </div>
  );

  // An older backend: the page without its numbers.
  if (missing) {
    return (
      <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
        <div className="flex items-center gap-3">
          <h2 className="text-sm font-bold text-white">{team.name}</h2>
          <span className="flex-1" />
          {switcher}
        </div>
        {lists}
      </div>
    );
  }
  return (
    <StatsFrame panel={panel} title={team.name} period={period} onPeriod={setPeriod} head={data} error={error} stale={stale} actions={switcher}>
      {data && (
        <StatTiles tiles={[
          ...runTiles(data.runs),
          { label: "Tokens", value: formatCount(data.tokens.total), note: `${formatCount(data.chat_tokens.total)} in chats` },
          { label: "Datasources", value: formatCount(data.counts.datasources) },
        ]} />
      )}
      {lists}
      {data && (
        <div className="grid gap-4 items-start xl:grid-cols-2">
          <RankedBars title="Tokens per workflow, top 10" items={data.workflows.filter((w) => w.tokens.total > 0).map((w) => ({
            id: w.id, label: statName(w), value: w.tokens.total, text: formatCount(w.tokens.total),
            note: `${formatCount(w.runs)} ${w.runs === 1 ? "run" : "runs"}`,
            onOpen: w.deleted || !w.name ? undefined : () => nav.openItem({ kind: "workflow", id: w.id }),
          }))} />
          <RankedBars title="Tokens per agent, top 10" items={data.agents.filter((a) => a.tokens.total > 0).map((a) => ({
            id: a.id, label: statName(a), value: a.tokens.total, text: formatCount(a.tokens.total),
            note: `${formatCount(a.steps)} ${a.steps === 1 ? "step" : "steps"}`,
            onOpen: a.deleted || !a.name ? undefined : () => nav.openItem({ kind: "agent", id: a.id }),
          }))} />
        </div>
      )}
      {data?.people && <PeopleTable people={data.people} />}
    </StatsFrame>
  );
}

/** Numbers per person; the backend sends them to the team's admins only. */
function PeopleTable({ people }: { people: NonNullable<TeamStats["people"]> }) {
  return (
    <section aria-labelledby="team-people" className="rounded-xl border border-slate-800 bg-slate-900/50 px-4 py-3">
      <h3 id="team-people" className="text-xs font-semibold text-slate-200">Per person</h3>
      <p className="text-[11px] text-slate-500">Runs they started by hand, and their tokens. Only admins see this.</p>
      <div className="overflow-x-auto">
        <table className="mt-2 w-full text-xs text-slate-300">
          <thead className="text-[11px] text-slate-500">
            <tr>
              <th scope="col" className="py-1 text-left font-normal">Name</th>
              <th scope="col" className="text-right font-normal">Runs</th>
              <th scope="col" className="text-right font-normal">Tokens</th>
              <th scope="col" className="text-right font-normal">of these in chats</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {people.map((p) => (
              <tr key={p.sub} className="border-t border-slate-800">
                <th scope="row" className="py-1.5 text-left font-normal">
                  {p.name || p.sub}{" "}
                  {p.role === "admin" && <span className="text-[10px] text-slate-500">admin</span>}
                </th>
                <td className="text-right">{formatCount(p.runs)}</td>
                <td className="text-right">{formatCount(p.tokens.total)}</td>
                <td className="text-right">{formatCount(p.chat_tokens.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

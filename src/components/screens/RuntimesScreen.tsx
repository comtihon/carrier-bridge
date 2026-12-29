"use client";

import { Fragment, useState } from "react";
import { ChevronRight } from "lucide-react";
import { clsx } from "clsx";
import { usePanelStatistics, useStatistics } from "@/hooks/useStatistics";
import { DEFAULT_PERIOD, formatCount, type Period } from "@/lib/statistics";
import { statName, type RuntimeStat, type RuntimeStats, type RuntimeUsageStats } from "@/lib/statisticsApi";
import type { PanelScreenProps } from "../shell/EmptyPanelScreen";
import { useShellNav } from "../shell/nav";
import { PeriodPicker } from "../stats/PeriodPicker";
import { RankedBars } from "../stats/RankedBars";
import { SinceNote } from "../stats/StatsFrame";
import { StatsScreen } from "./StatsScreen";

const KINDS: Record<RuntimeStat["kind"], string> = {
  local: "Inside carrier", docker: "Docker", k8s: "Kubernetes", runner: "Machine", pool: "Pool",
};

function nameOf(runtime: RuntimeStat): string {
  // `local`, `docker` and `k8s` are one row each and have no id.
  return runtime.id === null && !runtime.name ? KINDS[runtime.kind] : statName(runtime);
}

/** A number with a small bar: its share of the largest in the column. */
function Meter({ value, max }: { value: number; max: number }) {
  return (
    <span className="flex items-center gap-2">
      <span aria-hidden className="h-1.5 flex-1">
        <span className={clsx("block h-full rounded-r bg-sky-500", value > 0 && "min-w-0.5")}
          style={{ width: max > 0 ? `${(value / max) * 100}%` : 0 }} />
      </span>
      <span className="w-12 text-right tabular-nums">{formatCount(value)}</span>
    </span>
  );
}

/** Which runtimes do the work: workflows, agents and tokens of each. */
export function RuntimesScreen({ panel }: PanelScreenProps) {
  const stats = usePanelStatistics<RuntimeStats>(panel, "runtimes");
  return (
    <StatsScreen panel={panel} stats={stats}>
      {({ runtimes }) => (runtimes.length === 0
        ? <p className="text-xs text-slate-500">No runtime yet. Connect a machine from the panel.</p>
        : <RuntimeTable runtimes={[...runtimes].sort((a, b) => b.tokens.total - a.tokens.total || nameOf(a).localeCompare(nameOf(b)))} />)}
    </StatsScreen>
  );
}

function RuntimeTable({ runtimes }: { runtimes: RuntimeStat[] }) {
  const nav = useShellNav();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const max = (of: (r: RuntimeStat) => number) => Math.max(0, ...runtimes.map(of));
  const most = { workflows: max((r) => r.workflows), agents: max((r) => r.agents), tokens: max((r) => r.tokens.total) };
  const toggle = (key: string) => {
    const next = new Set(open);
    if (!next.delete(key)) next.add(key);
    setOpen(next);
  };
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/50">
      <table className="w-full min-w-[40rem] text-xs text-slate-300">
        <thead className="text-[11px] text-slate-500">
          <tr>
            <th scope="col" className="w-2/5 px-4 py-2 text-left font-normal">Runtime</th>
            <th scope="col" className="px-4 text-right font-normal">Workflows</th>
            <th scope="col" className="px-4 text-right font-normal">Agents</th>
            <th scope="col" className="px-4 text-right font-normal">Tokens</th>
            <th scope="col" className="px-4 text-right font-normal">Runs</th>
          </tr>
        </thead>
        <tbody>
          {runtimes.map((runtime) => {
            const { key, kind, id, members, via_pools: viaPools } = runtime;
            const name = nameOf(runtime);
            const expanded = open.has(key);
            return (
              <Fragment key={key}>
                <tr className="border-t border-slate-800">
                  <th scope="row" className="px-4 py-2 text-left font-normal">
                    <span className="flex items-center gap-1.5">
                      {members.length > 0 ? (
                        <button type="button" onClick={() => toggle(key)} aria-expanded={expanded} aria-label={`Members of ${name}`}
                          className="-ml-1 rounded-sm p-0.5 text-slate-500 hover:bg-slate-800 hover:text-slate-200">
                          <ChevronRight className={clsx("h-3.5 w-3.5 transition-transform motion-reduce:transition-none", expanded && "rotate-90")} />
                        </button>
                      ) : <span aria-hidden className="w-3.5" />}
                      {kind === "runner" && id && !runtime.deleted ? (
                        <button type="button" onClick={() => nav.openItem({ kind: "runtime", id })}
                          className="truncate text-slate-100 hover:text-sky-300 hover:underline">{name}</button>
                      ) : <span className="truncate text-slate-100">{name}</span>}
                      {name !== KINDS[kind] && <span className="shrink-0 text-[10px] text-slate-500">{KINDS[kind]}</span>}
                    </span>
                    {viaPools && viaPools.steps > 0 && (
                      <span className="block pl-5 text-[10px] text-slate-500"
                        title="Counted in the rows of the pools">
                        plus {formatCount(viaPools.tokens.total)} tokens through pools
                      </span>
                    )}
                  </th>
                  <td className="px-4"><Meter value={runtime.workflows} max={most.workflows} /></td>
                  <td className="px-4"><Meter value={runtime.agents} max={most.agents} /></td>
                  <td className="px-4"><Meter value={runtime.tokens.total} max={most.tokens} /></td>
                  <td className="px-4 text-right tabular-nums">{formatCount(runtime.runs)}</td>
                </tr>
                {expanded && members.map((member, i) => (
                  <tr key={`${member.agent_id ?? "hidden"} ${i}`} className="bg-slate-950/40 text-slate-400">
                    <th scope="row" className="py-1.5 pl-10 pr-4 text-left font-normal">
                      {member.agent_name || member.runner_name
                        ? [member.agent_name, member.runner_name].filter(Boolean).join(" on ")
                        : "Members you cannot see"}
                    </th>
                    <td /><td />
                    <td className="px-4"><Meter value={member.tokens.total} max={most.tokens} /></td>
                    <td className="px-4 text-right tabular-nums">{formatCount(member.runs)}</td>
                  </tr>
                ))}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** What used one machine, for its configuration page; nothing where the backend cannot tell. */
export function RuntimeUsage({ runnerId }: { runnerId: string }) {
  const nav = useShellNav();
  const [period, setPeriod] = useState<Period>(DEFAULT_PERIOD);
  const { data } = useStatistics<RuntimeUsageStats>(`runtimes/${encodeURIComponent(`runner:${runnerId}`)}/usage`, period);
  if (!data) return null;
  return (
    <section className="space-y-2" aria-labelledby="runtime-usage">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="runtime-usage" className="text-xs font-semibold text-slate-300">Usage</h2>
        <SinceNote head={data} />
        <span className="flex-1" />
        <PeriodPicker value={period} onChange={setPeriod} />
      </div>
      <div className="grid gap-3 items-start lg:grid-cols-2">
        <RankedBars title="Tokens per workflow" limit={5} items={data.workflows.map((w) => ({
          id: w.id, label: statName(w), value: w.tokens.total, text: formatCount(w.tokens.total),
          note: `${formatCount(w.runs)} ${w.runs === 1 ? "run" : "runs"}`,
          onOpen: w.deleted ? undefined : () => nav.openItem({ kind: "workflow", id: w.id }),
        }))} />
        <RankedBars title="Tokens per agent" limit={5} items={data.agents.map((a) => ({
          id: a.id, label: statName(a), value: a.tokens.total, text: formatCount(a.tokens.total),
          note: `${formatCount(a.steps)} ${a.steps === 1 ? "step" : "steps"}`,
          onOpen: a.deleted ? undefined : () => nav.openItem({ kind: "agent", id: a.id }),
        }))} />
      </div>
    </section>
  );
}

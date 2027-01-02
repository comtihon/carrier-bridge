"use client";

import useSWR from "swr";
import { clsx } from "clsx";
import { Loader2, Plus } from "lucide-react";
import { useRunGroups } from "@/hooks/useRunGroups";
import { usePanelStatistics } from "@/hooks/useStatistics";
import { useSystemItemsShown } from "@/hooks/useSystemItemsShown";
import { fetchWorkflows } from "@/lib/api";
import { visibleWorkflows } from "@/lib/integrationWorkflows";
import { formatAgo } from "@/lib/runners";
import { systemWorkflowLabel } from "@/lib/systemWorkflow";
import { runBadgeStatus } from "@/lib/runOutcome";
import { formatCount, PERIOD_LABELS } from "@/lib/statistics";
import { statName, type RunStats } from "@/lib/statisticsApi";
import type { WorkflowDefinition } from "@/lib/types";
import { isAutoWorkflow, isChatWork } from "@/lib/workflowKind";
import { StatusBadge } from "../StatusBadge";
import { useCurrentUser } from "../Visibility";
import { EmptyPanelScreen, type PanelScreenProps } from "../shell/EmptyPanelScreen";
import { useShellNav } from "../shell/nav";
import { PeriodPicker } from "../stats/PeriodPicker";
import { RankedBars } from "../stats/RankedBars";
import { SinceNote } from "../stats/StatsFrame";
import { ItemList, type ListedItem } from "./ItemList";

/** Workflows whose latest runs are looked at for "Recent". */
const RECENT = 20;

/** The most rows the backend ranks. */
const RANKED = 50;

/** `starred` and `system` are absent on older backends. */
type ListedWorkflow = WorkflowDefinition & { starred?: boolean; system?: boolean };

/** Starred workflows, the ones that ran last, what each used in tokens, and a way to a new one. */
export function WorkflowsScreen({ panel }: PanelScreenProps) {
  const nav = useShellNav();
  const me = useCurrentUser();
  const withSystem = useSystemItemsShown(panel);
  const { data, isLoading } = useSWR<ListedWorkflow[]>("/workflows", () => fetchWorkflows(), { revalidateOnFocus: false });
  const { groups, isLoading: runsLoading } = useRunGroups(0, RECENT, []);
  const { data: stats, error, missing, stale, period, setPeriod } = usePanelStatistics<RunStats>(panel, `runs?top=${RANKED}`);

  if (isLoading || runsLoading) return <Loader2 aria-label="Loading" className="mx-auto mt-16 h-5 w-5 animate-spin text-slate-500" />;

  const workflows = visibleWorkflows(data ?? [], me)
    .filter((w) => !isChatWork(w.id) && (withSystem || !(w.system || systemWorkflowLabel(w))));
  const latest = new Map(groups.map((g) => [g.workflow_id, g.latest]));
  const used = (stats?.tokens_by_workflow ?? []).filter((w) => w.tokens.total > 0);
  const tokens = new Map(used.map((w) => [w.id, w.tokens.total]));
  const item = (w: ListedWorkflow): ListedItem => {
    const run = latest.get(w.id);
    const total = tokens.get(w.id);
    return {
      id: w.id, label: w.name || w.id, onOpen: () => nav.openItem({ kind: "workflow", id: w.id }),
      note: (
        <>
          {w.enabled === false && <span>disabled</span>}
          <span>{isAutoWorkflow(w) ? "Auto" : "Manual"}</span>
          {total !== undefined && <span title={PERIOD_LABELS[period]}>{formatCount(total)} tokens</span>}
          {run && <span>{formatAgo(run.created_at)}</span>}
          {run && <StatusBadge size="xs" status={runBadgeStatus(run)} />}
        </>
      ),
    };
  };
  const starred = workflows.filter((w) => w.starred).sort((a, b) => a.name.localeCompare(b.name));
  const byId = new Map(workflows.map((w) => [w.id, w]));
  // The groups come with the newest run first; one of a deleted workflow opens nothing.
  const recent = groups.flatMap((g) => byId.get(g.workflow_id) ?? []);

  if (starred.length === 0 && recent.length === 0 && used.length === 0) return <EmptyPanelScreen panel={panel} />;
  return (
    <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
      <div className="flex items-center gap-3">
        <h2 className="text-sm font-bold text-white">Workflows</h2>
        {stats && <SinceNote head={stats} />}
        <span className="flex-1" />
        <button type="button" onClick={() => nav.newItem("workflow")}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-violet-700 hover:bg-violet-600 text-white text-[11px] font-semibold transition-colors">
          <Plus className="w-3 h-3" />New workflow
        </button>
        {!missing && <PeriodPicker value={period} onChange={setPeriod} />}
      </div>
      {error && !missing && <p role="alert" className="text-xs text-red-400">{error}</p>}
      <div className="grid gap-4 items-start xl:grid-cols-2">
        {starred.length > 0 && <ItemList title="Starred" limit={RECENT} empty="" items={starred.map(item)} />}
        {recent.length > 0 && <ItemList title="Ran last" limit={10} empty="" items={recent.map(item)} />}
        {stats && (
          <div aria-busy={stale} className={clsx("transition-opacity motion-reduce:transition-none xl:col-span-2", stale && "opacity-60")}>
            <RankedBars title="Tokens per workflow" empty="No workflow used tokens in this period."
              items={used.map((w) => ({
                id: w.id, label: statName(w), value: w.tokens.total, text: formatCount(w.tokens.total),
                note: `${formatCount(w.runs)} ${w.runs === 1 ? "run" : "runs"}`,
                onOpen: w.deleted ? undefined : () => nav.openItem({ kind: "workflow", id: w.id }),
              }))} />
          </div>
        )}
      </div>
    </div>
  );
}

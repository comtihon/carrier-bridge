"use client";

import useSWR from "swr";
import { Loader2, Plus } from "lucide-react";
import { useRunGroups } from "@/hooks/useRunGroups";
import { useSystemItemsShown } from "@/hooks/useSystemItemsShown";
import { fetchWorkflows } from "@/lib/api";
import { visibleWorkflows } from "@/lib/integrationWorkflows";
import { formatAgo } from "@/lib/runners";
import { systemWorkflowLabel } from "@/lib/systemWorkflow";
import { runBadgeStatus } from "@/lib/runOutcome";
import type { WorkflowDefinition } from "@/lib/types";
import { isAutoWorkflow } from "@/lib/workflowKind";
import { StatusBadge } from "../StatusBadge";
import { useCurrentUser } from "../Visibility";
import { EmptyPanelScreen, type PanelScreenProps } from "../shell/EmptyPanelScreen";
import { useShellNav } from "../shell/nav";
import { ItemList, type ListedItem } from "./ItemList";

/** Workflows whose latest runs are looked at for "Recent". */
const RECENT = 20;

/** `starred` and `system` are absent on older backends. */
type ListedWorkflow = WorkflowDefinition & { starred?: boolean; system?: boolean };

/** Starred workflows, the ones that ran last, and a way to a new one. */
export function WorkflowsScreen({ panel }: PanelScreenProps) {
  const nav = useShellNav();
  const me = useCurrentUser();
  const withSystem = useSystemItemsShown(panel);
  const { data, isLoading } = useSWR<ListedWorkflow[]>("/workflows", () => fetchWorkflows(), { revalidateOnFocus: false });
  const { groups, isLoading: runsLoading } = useRunGroups(0, RECENT, []);

  if (isLoading || runsLoading) return <Loader2 aria-label="Loading" className="mx-auto mt-16 h-5 w-5 animate-spin text-slate-500" />;

  const workflows = visibleWorkflows(data ?? [], me).filter((w) => withSystem || !(w.system || systemWorkflowLabel(w)));
  const latest = new Map(groups.map((g) => [g.workflow_id, g.latest]));
  const item = (w: ListedWorkflow): ListedItem => {
    const run = latest.get(w.id);
    return {
      id: w.id, label: w.name || w.id, onOpen: () => nav.openItem({ kind: "workflow", id: w.id }),
      note: (
        <>
          {w.enabled === false && <span>disabled</span>}
          <span>{isAutoWorkflow(w) ? "Auto" : "Manual"}</span>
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

  if (starred.length === 0 && recent.length === 0) return <EmptyPanelScreen panel={panel} />;
  return (
    <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
      <div className="flex items-center gap-3">
        <h2 className="text-sm font-bold text-white">Workflows</h2>
        <span className="flex-1" />
        <button type="button" onClick={() => nav.newItem("workflow")}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-violet-700 hover:bg-violet-600 text-white text-[11px] font-semibold transition-colors">
          <Plus className="w-3 h-3" />New workflow
        </button>
      </div>
      <div className="grid gap-4 items-start xl:grid-cols-2">
        {starred.length > 0 && <ItemList title="Starred" limit={RECENT} empty="" items={starred.map(item)} />}
        {recent.length > 0 && <ItemList title="Ran last" limit={10} empty="" items={recent.map(item)} />}
      </div>
    </div>
  );
}

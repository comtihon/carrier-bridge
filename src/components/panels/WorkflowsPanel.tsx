"use client";

import { Layers, Loader2, Plus } from "lucide-react";
import { clsx } from "clsx";
import { PanelShell } from "./dock";
import { WorkflowDefinitionCard } from "../WorkflowDefinitionCard";
import { IntegrationWorkflowStack } from "../IntegrationWorkflowStack";
import { SystemItemsToggle } from "../SystemItemsToggle";
import type { SystemFilter } from "@/hooks/useSystemItems";
import { usePersistentBoolean } from "@/hooks/usePersistentBoolean";
import { groupWorkflowsByIntegration } from "@/lib/workflowGroups";
import { groupWorkflowsByTeam } from "@/lib/workflowTeamGroups";
import type { WorkflowDefinition } from "@/lib/types";

/** localStorage key of the panel's "group by team" choice. */
export const GROUP_WORKFLOWS_KEY = "carrier-bridge.workflows.groupByTeam";

export interface WorkflowsPanelProps {
  /** The workflows the user may see, in the backend's order. */
  workflows: WorkflowDefinition[];
  loading: boolean;
  /** The workflow open in the editor. */
  selectedId: string | null;
  /** The workflow whose definition is being fetched. */
  openingId: string | null;
  /** Workflows whose runs the user hid. */
  hiddenIds: ReadonlySet<string>;
  onClose: () => void;
  onNew: () => void;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
  onToggleHidden: (id: string) => void;
  onToggleEnabled: (id: string) => void;
  onDuplicate: (workflow: WorkflowDefinition) => void;
  onToggleStar?: (id: string) => void;
  systemFilter?: SystemFilter;
  /** Why the last star was not stored. */
  error?: string | null;
}

export function WorkflowsPanel({
  workflows, loading, selectedId, openingId, hiddenIds, onClose, onNew,
  onOpen, onDelete, onToggleHidden, onToggleEnabled, onDuplicate, onToggleStar, systemFilter, error,
}: WorkflowsPanelProps) {
  const [grouped, setGrouped] = usePersistentBoolean(GROUP_WORKFLOWS_KEY, false);
  // An integration's workflows (gbrain's pack, say) fold into one stack each,
  // so they don't bury the user's own workflows.
  // A starred one leaves its stack: the star is there to find it at once.
  const starred = workflows.filter((wf) => wf.starred);
  const { own: others, groups: integrations } = groupWorkflowsByIntegration(workflows.filter((wf) => !wf.starred));
  const own = [...starred, ...others];

  const card = (wf: WorkflowDefinition) => (
    <WorkflowDefinitionCard
      key={wf.id}
      workflow={wf}
      selected={selectedId === wf.id}
      loading={openingId === wf.id}
      hidden={hiddenIds.has(wf.id)}
      disabled={wf.enabled === false}
      onEdit={() => onOpen(wf.id)}
      onDelete={() => onDelete(wf.id)}
      onToggleHidden={() => onToggleHidden(wf.id)}
      onToggleEnabled={() => onToggleEnabled(wf.id)}
      onDuplicate={() => onDuplicate(wf)}
      onToggleStar={onToggleStar && (() => onToggleStar(wf.id))}
    />
  );

  return (
    <PanelShell id="workflows" onClose={onClose}
      actions={loading && <Loader2 className="w-3 h-3 text-slate-500 animate-spin" />}>
      <div className="flex items-center gap-1 px-2 pt-2 shrink-0">
        <button onClick={onNew} title="New workflow"
          className="flex items-center gap-1 px-2 py-1 rounded-lg bg-violet-700 hover:bg-violet-600 text-white text-[11px] font-semibold transition-colors">
          <Plus className="w-3 h-3" />New
        </button>
        <span className="flex-1" />
        {systemFilter && <SystemItemsToggle filter={systemFilter} items="workflows" />}
        <button type="button" onClick={() => setGrouped(!grouped)} aria-pressed={grouped}
          aria-label="Group workflows by team"
          title={grouped ? "Grouped by team: click to list every workflow" : "Group workflows by team"}
          className={clsx(
            "shrink-0 p-1.5 rounded-lg border transition-colors",
            grouped ? "border-violet-700 bg-violet-950/50 text-violet-200" : "border-slate-700 bg-slate-800/60 text-slate-400 hover:text-slate-200",
          )}>
          <Layers className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {error && (
          <p role="alert" className="text-[10px] text-red-400 bg-red-950/30 border border-red-800 rounded-sm px-2 py-1">{error}</p>
        )}
        {grouped
          ? groupWorkflowsByTeam(own, new Set(starred.map((wf) => wf.id))).map((group) => (
            <section key={group.key} aria-label={group.label} className="space-y-1 pb-2">
              <h3 className="flex items-center gap-1.5 px-1 pt-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                <span className="truncate">{group.label}</span>
                <span className="font-normal">{group.workflows.length}</span>
              </h3>
              {group.workflows.map(card)}
            </section>
          ))
          : own.map(card)}
        {integrations.map((group) => (
          <IntegrationWorkflowStack key={group.integration} group={group} selectedId={selectedId} renderWorkflow={card} />
        ))}
        {!loading && workflows.length === 0 && (
          <div className="flex flex-col items-center justify-center h-32 gap-2 text-center">
            <p className="text-xs text-slate-500">No workflows found.</p>
            <p className="text-[10px] text-slate-600">Create one, or check that the backend is running.</p>
          </div>
        )}
      </div>
    </PanelShell>
  );
}

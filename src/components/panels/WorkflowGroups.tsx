"use client";

import type { ReactNode } from "react";
import { IntegrationWorkflowStack } from "../IntegrationWorkflowStack";
import { groupWorkflowsByIntegration } from "@/lib/workflowGroups";
import { groupWorkflowsByTeam } from "@/lib/workflowTeamGroups";
import type { WorkflowDefinition } from "@/lib/types";

/**
 * Workflows as the panels list them: an integration's (gbrain's pack, say) folded
 * into one stack each, so that they don't bury the user's own, and those by team
 * when `byTeam`. A starred one leaves its stack: the star is there to find it at once.
 */
export function WorkflowGroups<T extends WorkflowDefinition>({ workflows, byTeam, selectedId, renderWorkflow, stackNote }: {
  workflows: T[];
  byTeam: boolean;
  selectedId: string | null;
  renderWorkflow: (workflow: T) => ReactNode;
  /** What a folded stack says about its workflows; otherwise how many are switched on. */
  stackNote?: (workflows: T[]) => ReactNode;
}) {
  const starred = workflows.filter((wf) => wf.starred);
  const { own: others, groups: integrations } = groupWorkflowsByIntegration(workflows.filter((wf) => !wf.starred));
  const own = [...starred, ...others];
  return (
    <>
      {byTeam
        ? groupWorkflowsByTeam(own, new Set(starred.map((wf) => wf.id))).map((group) => (
          <section key={group.key} aria-label={group.label} className="space-y-1 pb-2">
            <h3 className="flex items-center gap-1.5 px-1 pt-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              <span className="truncate">{group.label}</span>
              <span className="font-normal">{group.workflows.length}</span>
            </h3>
            {group.workflows.map(renderWorkflow)}
          </section>
        ))
        : own.map(renderWorkflow)}
      {integrations.map((group) => (
        <IntegrationWorkflowStack key={group.integration} group={group} selectedId={selectedId}
          renderWorkflow={renderWorkflow} note={stackNote?.(group.workflows)} />
      ))}
    </>
  );
}

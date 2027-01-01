"use client";

import { Fragment, type ReactNode } from "react";
import { StackChildren, StackedCard, StackToggle } from "./StackedCard";
import { SystemWorkflowTag } from "./SystemWorkflowTag";
import { usePersistentBoolean } from "@/hooks/usePersistentBoolean";
import { SYSTEM_ROW } from "@/lib/systemWorkflow";
import type { IntegrationWorkflowGroup } from "@/lib/workflowGroups";
import type { WorkflowDefinition } from "@/lib/types";

/** localStorage key of whether an integration's workflow stack is unfolded. */
export function workflowStackKey(integration: string): string {
  return `carrier-bridge.workflows.stack.${integration}`;
}

/**
 * An integration's workflows as one stack of the runs
 * and workflows panels: folded, it says how many workflows the integration
 * has and how they stand; unfolded, it lists them. The fold state
 * is remembered per integration.
 */
export function IntegrationWorkflowStack<T extends WorkflowDefinition>({ group, selectedId, renderWorkflow, note }: {
  group: IntegrationWorkflowGroup<T>;
  /** The workflow that is open: its stack is marked while folded. */
  selectedId: string | null;
  renderWorkflow: (wf: T) => ReactNode;
  /** Instead of how many of the workflows are switched on; null for neither. */
  note?: ReactNode;
}) {
  const [open, setOpen] = usePersistentBoolean(workflowStackKey(group.integration), false);
  const total = group.workflows.length;
  const disabled = group.workflows.filter((wf) => wf.enabled === false).length;
  const holdsSelected = !open && group.workflows.some((wf) => wf.id === selectedId);
  const noun = `workflow${total === 1 ? "" : "s"}`;
  const preview = group.workflows.slice(0, 3).map((wf) => wf.name).join(", ");

  return (
    <div data-testid={`workflow-stack-${group.integration}`}>
      <StackedCard count={total} tinted className={holdsSelected ? "border-violet-600 bg-violet-950/40" : SYSTEM_ROW}>
        <StackToggle open={open} onToggle={() => setOpen(!open)}
          label={`${open ? "Fold" : "Unfold"} ${group.label} workflows: ${total} ${noun}`}>
          <span className="text-[11px] font-semibold text-slate-300 flex-1 truncate">{total} {noun}</span>
          <SystemWorkflowTag label={group.label} />
        </StackToggle>
        {note !== undefined ? note && <div className="px-3 pt-0.5">{note}</div> : (
          <p className="flex items-center gap-2 px-3 pt-1 text-[10px] font-semibold" data-testid="workflow-stack-counts">
            <span className="text-emerald-400">{total - disabled} enabled</span>
            <span className={disabled ? "text-amber-400" : "text-slate-500"}>{disabled} disabled</span>
          </p>
        )}
        <p className="px-3 pb-2.5 pt-0.5 text-[10px] text-slate-500 truncate" title={preview}>
          {preview}{total > 3 ? ` +${total - 3} more` : ""}
        </p>
      </StackedCard>
      {open && (
        <StackChildren testId={`workflow-stack-items-${group.integration}`}>
          {group.workflows.map((wf) => <Fragment key={wf.id}>{renderWorkflow(wf)}</Fragment>)}
        </StackChildren>
      )}
    </div>
  );
}

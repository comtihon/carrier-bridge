"use client";

import { AgentQuestionCard } from "./AgentQuestionCard";
import { ApprovalPanel } from "./ApprovalPanel";
import { DynamicDecisionPanel } from "./dynamic/DynamicDecisionPanel";
import { effectiveStatus, hasPendingQuestion, type DynamicRunState, type WorkflowRun } from "@/lib/types";

/** The dynamic step whose decisions are open, when that is what the run waits for. */
export function openDynamicGate(run: WorkflowRun): DynamicRunState | undefined {
  return run.interrupt_payload?.type === "dynamic_approval"
    ? run.dynamic?.[String(run.interrupt_payload.step_id ?? "")]
    : undefined;
}

/** The form for an approval: the one of a dynamic step, or the one that fits the request. */
export function RunApproval({ run, onUpdate }: { run: WorkflowRun; onUpdate: (run: WorkflowRun) => void }) {
  const gate = openDynamicGate(run);
  return gate && run.can_approve !== false
    ? <DynamicDecisionPanel run={run} state={gate} onUpdate={onUpdate} />
    : <ApprovalPanel run={run} onUpdate={onUpdate} />;
}

/** Whatever a person has to answer before the run goes on. */
export function RunDecision({ run, onUpdate }: { run: WorkflowRun; onUpdate: (run: WorkflowRun) => void }) {
  const status = effectiveStatus(run);
  return (
    <div className="space-y-3">
      {(status === "waiting_approval" || status === "asking_context") && <RunApproval run={run} onUpdate={onUpdate} />}
      {hasPendingQuestion(run) && <AgentQuestionCard run={run} onUpdate={onUpdate} />}
    </div>
  );
}

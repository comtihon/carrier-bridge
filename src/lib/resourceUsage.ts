import { integrationOf } from "./integrationWorkflows";
import type { WorkflowDefinition } from "./types";

/**
 * Which of the workflows the caller can see use a thing, for the warnings
 * before it is taken away. Steps are searched whole: an agent can sit in a
 * step, in a dynamic step's pool, or in one of its nested parts.
 */

type Fields = Record<string, unknown>;

function anyObject(value: unknown, matches: (o: Fields) => boolean): boolean {
  if (Array.isArray(value)) return value.some((v) => anyObject(v, matches));
  if (!value || typeof value !== "object") return false;
  return matches(value as Fields) || Object.values(value).some((v) => anyObject(v, matches));
}

export function workflowsUsingAgents(workflows: WorkflowDefinition[], agentIds: string[]): WorkflowDefinition[] {
  const ids = new Set(agentIds);
  return workflows.filter((w) => anyObject(w.steps, (o) => typeof o.agent_id === "string" && ids.has(o.agent_id)));
}

/** Through one of its agents, or by naming the machine as the runtime of a use. */
export function workflowsUsingRunner(workflows: WorkflowDefinition[], runnerId: string, agentIds: string[]): WorkflowDefinition[] {
  const byAgent = new Set(workflowsUsingAgents(workflows, agentIds));
  return workflows.filter((w) => byAgent.has(w) || anyObject(w.steps, (o) => o.runner_id === runnerId));
}

export function workflowsUsingIntegration(workflows: WorkflowDefinition[], integration: string): WorkflowDefinition[] {
  return workflows.filter((w) => integrationOf(w) === integration || anyObject(w.steps, (o) =>
    typeof o.type === "string" && (o.type === integration || o.type.startsWith(`${integration}_`))));
}

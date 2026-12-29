import type { AgentSummary, EventSummary, ScriptSummary } from "./api";
import type { Ownership, WorkflowDefinition } from "./types";

export interface VisibleResources {
  agents: AgentSummary[];
  workflows: WorkflowDefinition[];
  scripts: ScriptSummary[];
  events: EventSummary[];
}

const sharedWith = (teamId: string) => (item: Ownership) => item.team_id === teamId && item.visibility !== "private";

/** Ids of the events that trigger a workflow. */
export function eventsOf(workflow: WorkflowDefinition): string[] {
  return ((workflow.steps ?? []) as unknown as Record<string, unknown>[])
    .filter((step) => step.type === "pubsub")
    // Older definitions name the event in `datasource`.
    .map((step) => step.event ?? step.datasource)
    .filter((id): id is string => typeof id === "string" && id !== "");
}

/** What of it is shared with a team. An event has no owner: it is the team's when it starts one of its workflows. */
export function resourcesOfTeam(all: VisibleResources, teamId: string): VisibleResources {
  const mine = sharedWith(teamId);
  const workflows = all.workflows.filter(mine);
  const events = new Set(workflows.flatMap(eventsOf));
  return {
    workflows,
    agents: all.agents.filter(mine),
    scripts: all.scripts.filter(mine),
    events: all.events.filter((e) => events.has(e.id)),
  };
}

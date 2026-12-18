/**
 * The workflows panel lists a user's own workflows one by one and folds every
 * integration's workflows (its defaults and the copies of them) into one
 * group per integration, so a pack of gbrain workflows is one row, not twenty.
 */
import { integrationLabel, integrationOf } from "./integrationWorkflows";
import type { IntegrationWorkflowFields } from "./types";

export interface IntegrationWorkflowGroup<T> {
  /** The integration's key, e.g. `gbrain`. */
  integration: string;
  /** Its display name, e.g. `gbrain` or `Sentry`. */
  label: string;
  workflows: T[];
}

/**
 * Splits the list into ordinary workflows and one group per integration.
 * Both keep the list's order; groups are sorted by their display name.
 */
export function groupWorkflowsByIntegration<T extends IntegrationWorkflowFields>(list: T[]): {
  own: T[];
  groups: IntegrationWorkflowGroup<T>[];
} {
  const own: T[] = [];
  const byIntegration = new Map<string, T[]>();
  for (const wf of list) {
    const integration = integrationOf(wf);
    if (integration === null) {
      own.push(wf);
      continue;
    }
    const members = byIntegration.get(integration);
    if (members) members.push(wf);
    else byIntegration.set(integration, [wf]);
  }
  const groups = Array.from(byIntegration, ([integration, workflows]) => ({
    integration, label: integrationLabel(integration), workflows,
  })).sort((a, b) => a.label.localeCompare(b.label));
  return { own, groups };
}

/**
 * Integration-managed workflows: the default workflows an integration (gbrain
 * and Sentry today, GitHub later) seeds when it is first connected, and the
 * copies users make of them. Both are admin-only: only someone who may change
 * the integration sees them. The backend filters too; this keeps the UI from
 * offering what the backend would refuse.
 */
import { isSuperAdmin, type CurrentUser } from "./api";
import type { IntegrationWorkflowFields } from "./types";

/** Display names of the integrations that seed workflows. */
const INTEGRATION_LABELS: Record<string, string> = {
  gbrain: "gbrain",
  sentry: "Sentry",
  github: "GitHub",
  immich: "Immich",
};

export function integrationLabel(integration: string): string {
  return INTEGRATION_LABELS[integration] ?? integration;
}

/** The integration a workflow belongs to, or null for an ordinary workflow. */
export function integrationOf(wf: IntegrationWorkflowFields | null | undefined): string | null {
  const name = wf?.integration?.trim();
  if (name) return name;
  // A backend that only sends managed_by still says which integration it is.
  const managed = wf?.managed_by?.trim();
  return managed?.startsWith("integration:") ? managed.slice("integration:".length) || null : null;
}

/** A default the integration manages ("Recreate" resets it), as opposed to a copy. */
export function isManagedDefault(wf: IntegrationWorkflowFields | null | undefined): boolean {
  return !!wf?.managed_by?.trim()?.startsWith("integration:");
}

/** "Default · gbrain" / "Copy · gbrain", or null for an ordinary workflow. */
export function integrationBadgeLabel(wf: IntegrationWorkflowFields | null | undefined): string | null {
  const integration = integrationOf(wf);
  if (!integration) return null;
  return `${isManagedDefault(wf) ? "Default" : "Copy"} · ${integrationLabel(integration)}`;
}

/**
 * Whether the caller may see and change integration workflows: whoever may
 * change the integration, i.e. a super admin. `null` (not known yet, or an
 * older backend without `/me`) leaves the decision to the backend.
 */
export function canAdminIntegrations(me: CurrentUser | null): boolean | null {
  if (me === null) return null;
  if (!me.auth_enabled) return true;
  return isSuperAdmin(me);
}

/** The list without integration workflows for a caller who may not see them. */
export function visibleWorkflows<T extends IntegrationWorkflowFields>(list: T[], me: CurrentUser | null): T[] {
  if (canAdminIntegrations(me) !== false) return list;
  return list.filter((wf) => integrationOf(wf) === null);
}

/** Default name offered for a copy. */
export function copyNameOf(name: string): string {
  const base = name.trim() || "Workflow";
  return `${base} (copy)`;
}

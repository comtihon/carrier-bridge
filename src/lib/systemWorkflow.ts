/**
 * Default and system workflows (an integration's defaults, e.g. gbrain or
 * Sentry, and copies of them) are told apart from users' own workflows in the
 * lists: a tinted background plus a text tag naming the integration.
 */
export function systemWorkflowLabel(fields: {
  integration?: string | null;
  managed_by?: string | null;
}): string | null {
  if (fields.integration) return fields.integration;
  if (fields.managed_by) return fields.managed_by.replace(/^integration:/, "") || "system";
  return null;
}

/** Background and border of a system workflow's row when not selected. */
export const SYSTEM_ROW = "border-indigo-900/70 bg-indigo-950/40 hover:border-indigo-800 hover:bg-indigo-950/60";

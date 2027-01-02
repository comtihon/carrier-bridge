import { ROUTING_KEYS } from "./loadedDefinition";

/**
 * Step types the canvas editor has dedicated fields for. Any other type
 * (github, github_trigger, git, dynamic_gate, or one a newer backend adds) keeps
 * its fields in `EditableNodeConfig.passthrough`, so opening and saving a
 * workflow in the designer does not strip them.
 */
const EDITED_STEP_TYPES = new Set<string>([
  "llm", "llm_structured", "mcp", "ask_context", "human_approval", "execute", "workflow",
  "cron", "pubsub", "sentry_trigger", "sentry", "http", "http_call", "python",
  "langgraph-agent", "claude-agent", "data_source", "combined_datasource", "data",
  "storage", "slack", "parallel", "join", "proceed_or", "switch", "dynamic",
  "gbrain_maintenance", "gbrain_call", "gbrain_events", "gbrain_next_item",
]);

/**
 * Fields of every step type that the editor reads and writes itself: the common
 * ones, and routing (drawn as edges). A config kept whole beside them must not
 * hold a second copy, which would bring back on save what the user cleared.
 */
const OWNED_KEYS = new Set([
  "id", "type", "name", "description", "when", "approvers", "max_loops", "success_criteria", "fail_criteria", ...ROUTING_KEYS,
]);

/** The fields of a raw API step that belong to its type. */
export function typeFields(step: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(step).filter(([k, v]) => !OWNED_KEYS.has(k) && v !== undefined));
}

export function isPassthroughStepType(type: string): boolean {
  return !EDITED_STEP_TYPES.has(type);
}

/** The fields of a raw API step to carry through unchanged, or undefined for an edited type. */
export function pickPassthrough(step: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!isPassthroughStepType(String(step.type ?? ""))) return undefined;
  return typeFields(step);
}

/** GitHub operations known across backend versions; the field also takes any other value. */
export const GITHUB_OPERATIONS = [
  "get_issue", "comment", "add_labels", "remove_labels", "check_pr_open", "merge",
  "sync_branch", "check_mergeable", "check_change", "commit_change",
  "submit_review", "dismiss_reviews",
] as const;

/** Step types that only start a workflow; they do not make it a manual one. */
const TRIGGER_TYPES: ReadonlySet<string> = new Set(["http", "cron", "pubsub", "sentry_trigger", "gbrain_events"]);

export function isTriggerStep(type: string): boolean {
  return TRIGGER_TYPES.has(type) || type === "github_trigger";
}

/**
 * The API's `dynamic` step makes an auto-workflow: agents are chosen for every
 * run. A workflow is one when that is its only working step (triggers aside);
 * one that mixes it with drawn steps is still a manual workflow.
 */
export function hasOnlyDynamicStep(types: string[]): boolean {
  return types.filter((t) => t === "dynamic").length === 1
    && types.every((t) => t === "dynamic" || TRIGGER_TYPES.has(t));
}

/** Whether a workflow, as the API lists it, is an auto-workflow. */
export function isAutoWorkflow(wf: { steps?: { type?: string }[] | null }): boolean {
  return hasOnlyDynamicStep((wf.steps ?? []).map((s) => String(s.type)));
}

import type {
  AutomationMode,
  DynamicStepConfig,
  EditableNodeConfig,
  EditableWorkflowDefinition,
  JobCategory,
  JobSlot,
} from "@/lib/types";
import { typeFields } from "@/lib/passthroughStep";

/** The step id a dynamic workflow's orchestrator step is saved under. */
export const DYNAMIC_STEP_ID = "orchestrator";

const TRIGGER_TYPES = new Set(["http", "cron", "pubsub", "sentry_trigger", "gbrain_events"]);

/** What a new dynamic workflow starts with. */
const NEW_SLOTS: Record<JobCategory, JobSlot> = {
  planning: { min: 0, max: 3 },
  execution: { min: 1, max: 8 },
  validation: { min: 0, max: 3 },
  integration: { min: 0, max: 1 },
};

/** What the backend uses for categories a step does not set. */
const UNSET_SLOTS: Record<JobCategory, JobSlot> = {
  planning: { min: 0, max: 5 },
  execution: { min: 0, max: 8 },
  validation: { min: 0, max: 4 },
  integration: { min: 0, max: 1 },
};

/** … and for what is missing in a slot. */
const EMPTY_SLOT: JobSlot = { min: 0, max: 5 };

/** The slot that applies to a category. */
export function jobSlot(jobs: DynamicStepConfig["jobs"], category: JobCategory): JobSlot {
  const set = jobs?.[category];
  return set ? { ...EMPTY_SLOT, ...set } : UNSET_SLOTS[category];
}

export const DEFAULT_LIMITS = {
  max_total_jobs: 30,
  max_handbacks: 3,
  max_delegations: 5,
  max_replans: 2,
  max_parallel: 4,
};

export const AUTOMATION_MODES: Array<{ value: AutomationMode; label: string; description: string }> = [
  { value: "ask", label: "Ask", description: "Approve the job plan, every handback, delegation and escalation." },
  { value: "plan", label: "Plan", description: "Approve the job plan once; then run unattended. Escalations and agent questions still ask." },
  { value: "auto", label: "Auto", description: "Run unattended. Only escalations (a job that keeps failing) and agent questions ask." },
  { value: "bypass", label: "Bypass", description: "Never ask. Escalations fail the run; questions are answered with “use your best judgement”." },
];

export const CATEGORY_LABELS: Record<JobCategory, string> = {
  planning: "Planning",
  execution: "Execution",
  validation: "Validation",
  integration: "Integration",
};

export function defaultDynamicConfig(): DynamicStepConfig {
  return {
    agent_pool: [],
    jobs: { ...NEW_SLOTS },
    automation: "plan",
    limits: { ...DEFAULT_LIMITS },
  };
}

/**
 * What the form starts from. A stored step keeps its job slots as they are:
 * the slots of a new workflow would demand an execution job of a step that
 * only reviews.
 */
export function editedDynamicConfig(stored: DynamicStepConfig | undefined): DynamicStepConfig {
  if (!stored) return defaultDynamicConfig();
  const { jobs: _jobs, ...defaults } = defaultDynamicConfig();
  return { ...defaults, ...stored };
}

/**
 * A dynamic workflow is one whose only working step is a `dynamic` step
 * (optionally behind a trigger). The designer shows its configuration instead
 * of a canvas; a workflow mixing static steps with a dynamic stage stays on
 * the canvas.
 */
export function isDynamicWorkflow(wf: Pick<EditableWorkflowDefinition, "nodes">): boolean {
  const steps = wf.nodes.filter((n) => !String(n.type).endsWith("-addon"));
  const dynamic = steps.filter((n) => n.type === "dynamic");
  return dynamic.length === 1 && steps.every((n) => n.type === "dynamic" || TRIGGER_TYPES.has(n.type));
}

export function dynamicNode(wf: Pick<EditableWorkflowDefinition, "nodes">): EditableNodeConfig | undefined {
  return wf.nodes.find((n) => n.type === "dynamic");
}

export function newDynamicWorkflow(id: string): EditableWorkflowDefinition {
  return {
    id,
    name: "New Workflow",
    description: "",
    nodes: [{ id: DYNAMIC_STEP_ID, type: "dynamic", name: "Orchestrator", dynamic: defaultDynamicConfig() }],
    edges: [],
    isNew: true,
  };
}

/** How the UI calls the two types: "auto" is what the API calls dynamic. */
export type WorkflowKind = "manual" | "auto";

/** What the New button opens: the settings page, where the type can still be chosen. */
export function newWorkflowDraft(id: string, kind: WorkflowKind = "manual"): EditableWorkflowDefinition {
  const blank = { id, name: "New Workflow", description: "", nodes: [], edges: [], isNew: true };
  return { ...(kind === "auto" ? newDynamicWorkflow(id) : blank), setup: true };
}

/** Fields of a raw API step that belong to the dynamic config. */
export function pickDynamicConfig(step: Record<string, unknown>): DynamicStepConfig {
  return { agent_pool: [], ...(typeFields(step) as Partial<DynamicStepConfig>) };
}

export const TOKEN_BUDGET_PROBLEM = "Token budget must be a whole number of at least 1.";

export function isTokenBudget(v: number): boolean {
  return Number.isSafeInteger(v) && v >= 1;
}

/** Empty = no budget. Anything but a whole number becomes 0, which is refused, rather than no limit. */
export function parseTokenBudget(text: string): number | undefined {
  const t = text.trim();
  if (!t) return undefined;
  const n = /^\d+$/.test(t) ? Number(t) : 0;
  return Number.isSafeInteger(n) ? n : 0;
}

/** Problems that would make the backend refuse the config (mirrors validate_dynamic_steps). */
export function dynamicConfigProblems(cfg: DynamicStepConfig): string[] {
  const problems: string[] = [];
  // The built-in default agent fills any job no pool agent fits, so with it
  // on, an empty pool or one without agents for a category still runs.
  const fallback = cfg.default_agent !== false;
  if (!cfg.agent_pool.length && !fallback) problems.push("Select at least one agent for the pool.");
  for (const cat of Object.keys(CATEGORY_LABELS) as JobCategory[]) {
    const { min, max } = jobSlot(cfg.jobs, cat);
    if (min > max) problems.push(`${CATEGORY_LABELS[cat]}: min exceeds max.`);
    const canFill = fallback || cfg.agent_pool.some((a) => !a.categories?.length || a.categories.includes(cat));
    if (min > 0 && cfg.agent_pool.length && !canFill) {
      problems.push(`No agent in the pool may fill ${cat} jobs (${CATEGORY_LABELS[cat]} min is ${min}).`);
    }
  }
  const budget = cfg.limits?.token_budget;
  if (budget != null && !isTokenBudget(budget)) problems.push(TOKEN_BUDGET_PROBLEM);
  if (cfg.repo && !cfg.repo.url.trim()) problems.push("Repository URL is empty.");
  return problems;
}

import type { DynamicStepResultUsage, DynamicTokensUsed, WorkflowRun } from "./types";

const USAGE_KEYS = ["tokens_used", "token_budget", "budget_exceeded", "usage_unknown_jobs", "blocked_by_repository"];

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * The part of a dynamic step's result about tokens and what blocked it. The
 * result sits in the step's output under the step's output key; undefined when
 * there is none yet, or an older backend wrote it.
 */
export function dynamicStepUsage(
  run: Pick<WorkflowRun, "steps" | "intermediate_outputs">,
  stepId: string,
): DynamicStepResultUsage | undefined {
  const output = run.steps?.find((s) => s.id === stepId)?.output;
  const candidates = [...Object.values(output ?? {}), run.intermediate_outputs?.[stepId]];
  return candidates.filter(isRecord).find((c) => USAGE_KEYS.some((k) => k in c));
}

const count = (n: number) => n.toLocaleString("en-US");

/** "1,200 of 5,000 tokens (input 1,000, cached 800, output 200)"; undefined without a total. */
export function tokensText(usage: DynamicStepResultUsage): string | undefined {
  const used: DynamicTokensUsed = isRecord(usage.tokens_used) ? usage.tokens_used : {};
  if (typeof used.total !== "number") return undefined;
  const budget = typeof usage.token_budget === "number" ? ` of ${count(usage.token_budget)}` : "";
  const parts = ([["input", used.input], ["cached", used.cached_input], ["output", used.output]] as const)
    .filter((p): p is [typeof p[0], number] => typeof p[1] === "number")
    .map(([label, n]) => `${label} ${count(n)}`);
  return `${count(used.total)}${budget} tokens${parts.length ? ` (${parts.join(", ")})` : ""}`;
}

/** The jobs whose usage is unknown, from a count or a list of job ids; undefined when none. */
export function unknownUsageText(value: unknown): string | undefined {
  if (typeof value === "number" && value > 0) return `Usage unknown for ${value} job${value === 1 ? "" : "s"}`;
  if (Array.isArray(value) && value.length > 0) return `Usage unknown for: ${value.map(String).join(", ")}`;
  return undefined;
}

/** What in the repository blocked the step: a flag, a reason or a list of reasons; undefined when nothing did. */
export function blockedByRepositoryText(value: unknown): string | undefined {
  if (!value || (Array.isArray(value) && value.length === 0)) return undefined;
  if (value === true) return "Blocked by the repository";
  const items = Array.isArray(value) ? value : [value];
  return `Blocked by the repository: ${items.map((v) => (typeof v === "string" ? v : JSON.stringify(v))).join(", ")}`;
}

/** The rules of the automatic cleanup in words, and what is wrong with them. Pure. */
import type { AutocleanSettings, CleanRule, RunCleanRule } from "./autocleanApi";

const MAX_DAYS = 3650;
const within = (value: number, max: number) => Number.isInteger(value) && value >= 1 && value <= max;

/** Whether saving these settings lets carrier delete something. */
export function deletesAnything({ scripts, agents, runs }: AutocleanSettings): boolean {
  return scripts.mode !== "disabled" || agents.mode !== "disabled" || runs.enabled;
}

export const needsDays = (rule: CleanRule) => rule.mode === "unused" || rule.mode === "both";

/** What keeps the settings from being saved, in the server's sense; empty = fine. */
export function autocleanProblems({ scripts, agents, runs }: AutocleanSettings): string[] {
  const problems: string[] = [];
  for (const [what, rule] of [["Scripts", scripts], ["Agents", agents]] as const) {
    if (!within(rule.days, MAX_DAYS)) problems.push(`${what}: days must be a whole number from 1 to ${MAX_DAYS}.`);
  }
  if (runs.keep_latest !== null && !within(runs.keep_latest, Infinity)) problems.push("Runs: keep at least the latest run.");
  if (runs.older_than && !within(runs.older_than.value, runs.older_than.unit === "days" ? MAX_DAYS : MAX_DAYS * 24)) {
    problems.push("Runs: the age must be at least 1 and at most ten years.");
  }
  if (runs.successful && runs.failed && runs.combine === "and") {
    problems.push("Runs: no run is both successful and failed. Combine the conditions with OR.");
  }
  if (runs.enabled && runConditions(runs).length === 0) problems.push("Runs: choose at least one condition.");
  return problems;
}

function runConditions(rule: RunCleanRule): string[] {
  return [
    rule.keep_latest !== null && `is not among the latest ${rule.keep_latest} of its workflow`,
    rule.successful && "succeeded",
    rule.failed && "failed",
    rule.older_than && `ended more than ${rule.older_than.value} ${rule.older_than.unit} ago`,
  ].filter((text): text is string => typeof text === "string");
}

/** "A run is deleted when it failed AND ended more than 30 days ago." */
export function runRuleText(rule: RunCleanRule): string {
  const conditions = runConditions(rule);
  if (conditions.length === 0) return "";
  const kept = rule.keep_latest === null ? "" : ` The latest ${rule.keep_latest} of each workflow always stay.`;
  return `A run is deleted when it ${conditions.join(rule.combine === "and" ? " AND " : " OR ")}.${kept}`;
}

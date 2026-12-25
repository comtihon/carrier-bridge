/** Pure helpers of the setup wizard. */
import type { IntegrationSetup, SetupCasting, SetupNeed } from "./types";

/** `selected` and everything that comes with it. */
export function withIncluded(setups: IntegrationSetup[], selected: string[]): string[] {
  const wanted = new Set(selected);
  // A setup includes only ones listed before it.
  for (const setup of [...setups].reverse()) {
    if (wanted.has(setup.key)) setup.includes.forEach((key) => wanted.add(key));
  }
  return setups.filter((s) => wanted.has(s.key)).map((s) => s.key);
}

/**
 * Every prerequisite of the selected setups once. One setup may have several
 * rows of a kind without a target. "Done" for everything in general is left
 * out where another setup, with other targets, found something to do.
 */
export function needsOf(setups: IntegrationSetup[], selected: string[]): SetupNeed[] {
  const seen = new Map<string, SetupNeed[]>();
  for (const setup of setups.filter((s) => selected.includes(s.key))) {
    const own = new Map<string, SetupNeed[]>();
    for (const need of setup.needs) {
      const id = `${need.key} ${need.target ?? ""}`;
      own.set(id, [...(own.get(id) ?? []), need]);
    }
    own.forEach((rows, id) => seen.set(id, rows));
  }
  const needs = [...seen.values()].flat();
  const open = new Set(needs.filter((need) => need.status !== "done").map((need) => need.key));
  return needs.filter((need) => need.status !== "done" || need.target !== null || !open.has(need.key));
}

/** Nobody fits where the workflow needs somebody. */
export function isUnstaffed(casting: SetupCasting): boolean {
  return casting.agent_id === null && casting.optional === false;
}

/** Where an agent works, by workflow: "Review pull requests: review, second look". */
export function placesOf(casting: SetupCasting, workflows: IntegrationSetup["workflows"]): string {
  const steps = new Map<string, string[]>();
  for (const { workflow, step } of casting.steps ?? []) steps.set(workflow, [...(steps.get(workflow) ?? []), step]);
  const nameOf = (key: string) => workflows.find((w) => w.default_key === key)?.name || key;
  return [...steps].map(([workflow, ids]) => `${nameOf(workflow)}: ${ids.join(", ")}`).join("; ");
}

export function isBlocking(need: SetupNeed): boolean {
  return need.required && need.status !== "done";
}

/** Pure helpers of the setup wizard. */
import type { IntegrationSetup, SetupNeed } from "./types";

/** `selected` and everything that comes with it. */
export function withIncluded(setups: IntegrationSetup[], selected: string[]): string[] {
  const wanted = new Set(selected);
  // A setup includes only ones listed before it.
  for (const setup of [...setups].reverse()) {
    if (wanted.has(setup.key)) setup.includes.forEach((key) => wanted.add(key));
  }
  return setups.filter((s) => wanted.has(s.key)).map((s) => s.key);
}

/** Every prerequisite of the selected setups once. */
export function needsOf(setups: IntegrationSetup[], selected: string[]): SetupNeed[] {
  const seen = new Map<string, SetupNeed>();
  for (const setup of setups.filter((s) => selected.includes(s.key))) {
    for (const need of setup.needs) seen.set(`${need.key} ${need.target ?? ""}`, need);
  }
  return [...seen.values()];
}

export function isBlocking(need: SetupNeed): boolean {
  return need.required && need.status !== "done";
}

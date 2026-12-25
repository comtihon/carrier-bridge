/** Pure helpers for the options of a setup. Generic over the integration. */
import type { IntegrationSetup, SetupOption } from "./types";

/** By target, some of the option's fields. */
export type TargetSettings = Record<string, Record<string, string | null>>;

/** What was entered so far, by the key of the option. */
export type OptionDrafts = Record<string, unknown>;

const isText = (value: unknown): value is string => typeof value === "string";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isTargetSettings(value: unknown): value is TargetSettings {
  return isRecord(value) && Object.values(value).every(
    (fields) => isRecord(fields) && Object.values(fields).every((field) => field === null || isText(field)),
  );
}

/** What this version can show in a form; people may have written anything else into the workflow. */
export type OptionForm =
  | { kind: "text" | "schedule" | "time_zone" | "choice"; value: string }
  | { kind: "targets"; value: string[] }
  | { kind: "target_settings"; value: TargetSettings }
  | { kind: "unknown_type" | "unknown_value" };

export function formOf(option: SetupOption, value: unknown): OptionForm {
  switch (option.type) {
    case "text":
    case "schedule":
    case "time_zone":
    case "choice":
      if (value === null || value === undefined) return { kind: option.type, value: "" };
      return isText(value) ? { kind: option.type, value } : { kind: "unknown_value" };
    case "targets":
      if (value === null || value === undefined) return { kind: "targets", value: [] };
      return Array.isArray(value) && value.every(isText) ? { kind: "targets", value } : { kind: "unknown_value" };
    case "target_settings":
      if (value === null || value === undefined) return { kind: "target_settings", value: {} };
      return isTargetSettings(value) ? { kind: "target_settings", value } : { kind: "unknown_value" };
    default:
      return { kind: "unknown_type" };
  }
}

/** What stands, or what was entered instead. */
export function currentValue(option: SetupOption, drafts: OptionDrafts): unknown {
  return option.key in drafts ? drafts[option.key] : option.value;
}

/** As it is sent: without spaces around texts and without empty settings. */
function normalised(option: SetupOption, value: unknown): unknown {
  const form = formOf(option, value);
  switch (form.kind) {
    case "unknown_type":
    case "unknown_value":
      return value;
    case "targets":
      return form.value;
    case "target_settings": {
      const settings: Record<string, Record<string, string>> = {};
      for (const [target, fields] of Object.entries(form.value)) {
        const filled = Object.entries(fields).flatMap(([key, text]) => (text?.trim() ? [[key, text.trim()]] : []));
        if (filled.length > 0) settings[target] = Object.fromEntries(filled) as Record<string, string>;
      }
      return settings;
    }
    default:
      return form.value.trim();
  }
}

/** Equal for equal values, whatever the order of keys and targets. */
function fingerprint(value: unknown): string {
  if (Array.isArray(value)) return JSON.stringify([...value].sort());
  return JSON.stringify(value, (_, inner: unknown) => (
    isRecord(inner) ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => (a < b ? -1 : 1))) : inner
  ));
}

export function isChanged(option: SetupOption, drafts: OptionDrafts): boolean {
  if (!(option.key in drafts)) return false;
  return fingerprint(normalised(option, drafts[option.key])) !== fingerprint(normalised(option, option.value));
}

/** Only what differs from what stands: the backend keeps the rest. */
export function changedOptions(options: SetupOption[], drafts: OptionDrafts): Record<string, unknown> {
  const changed = options.filter((option) => isChanged(option, drafts));
  return Object.fromEntries(changed.map((option) => [option.key, normalised(option, drafts[option.key])]));
}

/** The options of the `wanted` setups by setup. One that several of them have is only in the first. */
export function optionsBySetup(setups: IntegrationSetup[], wanted: string[]): Map<string, SetupOption[]> {
  const seen = new Set<string>();
  const found = new Map<string, SetupOption[]>();
  for (const setup of setups.filter((s) => wanted.includes(s.key))) {
    const own = (setup.options ?? []).filter((option) => !seen.has(option.key));
    own.forEach((option) => seen.add(option.key));
    found.set(setup.key, own);
  }
  return found;
}

/**
 * Whether repositories have to be selected for it. The backend does not say it
 * in a field of its own; a setup with an option for its targets asks there.
 */
export function needsTargets(setup: IntegrationSetup): boolean {
  return !(setup.options ?? []).some((option) => option.type === "targets");
}

/** `option 'key': why` is how the backend refuses a value; null for any other message. */
export function refusedOption(message: string | null, options: SetupOption[]): { key: string; why: string } | null {
  const match = /^option '([^']+)': ([\s\S]+)$/.exec(message ?? "");
  return match && options.some((option) => option.key === match[1]) ? { key: match[1], why: match[2] } : null;
}

/** `HH:MM` of a schedule that is once a day, else null. */
export function dailyTime(schedule: string): string | null {
  const match = /^(\d{1,2})\s+(\d{1,2})\s+\*\s+\*\s+\*$/.exec(schedule.trim());
  if (!match || Number(match[1]) > 59 || Number(match[2]) > 23) return null;
  return `${match[2].padStart(2, "0")}:${match[1].padStart(2, "0")}`;
}

/** The schedule of once a day at `HH:MM`; empty without a time. */
export function dailySchedule(time: string): string {
  const [hour, minute] = time.split(":").map(Number);
  return time && Number.isInteger(hour) && Number.isInteger(minute) ? `${minute} ${hour} * * *` : "";
}

export function sameTarget(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/** Those of `named` that carrier cannot reach any more. */
export function goneTargets(named: string[], targets: string[]): string[] {
  return named.filter((name) => !targets.some((target) => sameTarget(target, name)));
}

/** A value for people: the name of a choice, else the text itself. */
export function describeValue(option: SetupOption, value: unknown): string {
  if (!isText(value)) return JSON.stringify(value) ?? "";
  const daily = option.type === "schedule" ? dailyTime(value) : null;
  if (daily) return `every day at ${daily}`;
  return option.choices?.find((choice) => choice.value === value)?.name ?? value;
}

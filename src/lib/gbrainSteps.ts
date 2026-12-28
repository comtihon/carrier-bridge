/**
 * The three gbrain nodes (contract §2): serialisation between the editor's
 * `GbrainStepConfig` bag and the API step dict, plus their defaults and the
 * suggestion lists the property fields offer.
 *
 * - `gbrain_maintenance`: runs one maintenance phase until its cursor is done.
 * - `gbrain_call`: one allowed gbrain MCP operation with JSON arguments.
 * - `gbrain_events` (trigger): polls gbrain's event outbox; one run per event.
 * - `gbrain_next_item`: loop head of an agentic phase — the next planned item
 *   per visit, none when done or over budget.
 */
import type { ApiStepType, GbrainStepConfig } from "./types";

export const GBRAIN_STEP_TYPES = ["gbrain_maintenance", "gbrain_call", "gbrain_events", "gbrain_next_item"] as const;
export type GbrainStepType = (typeof GBRAIN_STEP_TYPES)[number];

export function isGbrainStep(type: string | undefined): type is GbrainStepType {
  return (GBRAIN_STEP_TYPES as readonly string[]).includes(type ?? "");
}

export const GBRAIN_STEP_LABELS: Record<GbrainStepType, string> = {
  gbrain_events: "gbrain Events",
  gbrain_maintenance: "gbrain Maintenance",
  gbrain_call: "gbrain Call",
  gbrain_next_item: "gbrain Next Item",
};

/**
 * What a step's `brain` may name: the workflow's team brain ("team", the
 * default), the global one, or the workflow's own team id — never another
 * team's brain.
 */
export function gbrainBrainOptions(teamId: string | null | undefined): Array<{ value: string; label: string }> {
  const opts = [
    { value: "", label: "Workflow team's brain, else the global one (default)" },
    { value: "global", label: "Global brain" },
  ];
  if (teamId) opts.push({ value: teamId, label: "This workflow's team brain (by id)" });
  return opts;
}

/** Known phases (`list_maintenance_phases`); the field also takes any other name. */
export const GBRAIN_PHASE_SUGGESTIONS: Array<{ phase: string; kind: "inline" | "agentic" }> = [
  { phase: "sync", kind: "inline" },
  { phase: "embed", kind: "inline" },
  { phase: "extract", kind: "inline" },
  { phase: "facts-absorb", kind: "inline" },
  { phase: "lint", kind: "inline" },
  { phase: "integrity", kind: "inline" },
  { phase: "backlinks", kind: "inline" },
  { phase: "synthesize", kind: "agentic" },
  { phase: "patterns", kind: "agentic" },
  { phase: "drift", kind: "agentic" },
  { phase: "enrich_thin", kind: "agentic" },
];

/** Operations a `gbrain_call` usually makes; the integration's allowlist decides. */
export const GBRAIN_OPERATION_SUGGESTIONS = [
  "list_maintenance_phases",
  "run_maintenance",
  "plan_maintenance",
  "submit_maintenance_result",
  "list_events",
];

/** Event types gbrain writes to its outbox (`list_events`). */
export const GBRAIN_EVENT_TYPES: Array<{ value: string; hint: string }> = [
  { value: "source_changed", hint: "a source's head moved" },
  { value: "ingest_received", hint: "a capture arrived" },
  { value: "github_webhook", hint: "a GitHub delivery reached gbrain" },
  { value: "facts_pending", hint: "facts wait to be absorbed" },
  { value: "embed_backlog", hint: "chunks wait to be embedded" },
];

export const GBRAIN_DEFAULT_POLL_INTERVAL_S = 60;

/** What a freshly dropped gbrain node starts with. */
export function defaultGbrainConfig(type: GbrainStepType): GbrainStepConfig {
  switch (type) {
    case "gbrain_maintenance":
      return { phase: "", until_done: true };
    case "gbrain_call":
      return { operation: "", arguments_text: "{}" };
    case "gbrain_events":
      return { types: [], poll_interval_s: GBRAIN_DEFAULT_POLL_INTERVAL_S, start_from: "latest" };
    case "gbrain_next_item":
      return { items: "{plan.result.items}" };
  }
}

function str(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() ? v : undefined;
}

function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

/** API step → the editor's bag. Unknown keys are ignored here; the save keeps them from the loaded step. */
export function gbrainConfigFromApi(step: Record<string, unknown>): GbrainStepConfig | undefined {
  const type = step.type;
  if (!isGbrainStep(typeof type === "string" ? type : undefined)) return undefined;
  const cfg: GbrainStepConfig = {};
  const brain = str(step.brain);
  if (brain) cfg.brain = brain;
  if (type === "gbrain_maintenance") {
    cfg.phase = typeof step.phase === "string" ? step.phase : "";
    const source = str(step.source_id);
    if (source) cfg.source_id = source;
    cfg.max_items = num(step.max_items);
    cfg.max_usd_per_batch = num(step.max_usd_per_batch);
    cfg.max_batches = num(step.max_batches);
    cfg.max_usd = num(step.max_usd);
    // The contract's default is true: only an explicit false turns it off.
    cfg.until_done = step.until_done !== false;
    if (step.dry_run === true) cfg.dry_run = true;
  } else if (type === "gbrain_call") {
    cfg.operation = typeof step.operation === "string" ? step.operation : "";
    cfg.arguments_text = step.arguments !== undefined ? JSON.stringify(step.arguments, null, 2) : "{}";
  } else if (type === "gbrain_events") {
    cfg.types = Array.isArray(step.types) ? step.types.map(String).filter(Boolean) : [];
    cfg.poll_interval_s = num(step.poll_interval_s) ?? GBRAIN_DEFAULT_POLL_INTERVAL_S;
    if (step.start_from === "earliest" || step.start_from === "latest") cfg.start_from = step.start_from;
  } else {
    cfg.items = typeof step.items === "string" ? step.items : "";
    cfg.max_usd = num(step.max_usd);
  }
  return cfg;
}

/** Parse the arguments text; an error message when it is not a JSON object. */
/**
 * An agent step's `brain_write_prefixes` as typed: one `{placeholder}` stays a
 * string (resolved per visit), anything else is a comma-separated list.
 */
export function parseWritePrefixes(text: string): string[] | string | undefined {
  const raw = text.trim();
  if (!raw) return undefined;
  if (/^\{[^{}]+\}$/.test(raw)) return raw;
  const list = raw.split(",").map((p) => p.trim()).filter(Boolean);
  return list.length ? list : undefined;
}

export function writePrefixesText(v: string[] | string | undefined): string {
  return Array.isArray(v) ? v.join(", ") : v ?? "";
}

export function parseGbrainArguments(text: string | undefined): { value: Record<string, unknown> } | { error: string } {
  const raw = (text ?? "").trim();
  if (!raw) return { value: {} };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { error: "arguments are not valid JSON" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { error: "arguments must be a JSON object" };
  }
  return { value: parsed as Record<string, unknown> };
}

/** Problems that would make the backend refuse the step, or null. */
export function gbrainStepProblem(type: ApiStepType, cfg: GbrainStepConfig | undefined): string | null {
  if (!isGbrainStep(type)) return null;
  const c = cfg ?? {};
  if (type === "gbrain_maintenance") {
    if (!c.phase?.trim()) return "choose a maintenance phase";
    for (const k of ["max_items", "max_batches"] as const) {
      const v = c[k];
      if (v !== undefined && (!Number.isInteger(v) || v < 1)) return `${k} must be a whole number ≥ 1`;
    }
    if (c.max_usd_per_batch !== undefined && !(c.max_usd_per_batch >= 0)) return "max_usd_per_batch must be ≥ 0";
    if (c.max_usd !== undefined && !(c.max_usd >= 0)) return "max_usd must be ≥ 0";
  } else if (type === "gbrain_next_item") {
    if (!c.items?.trim()) return "name the planned items, e.g. {plan.result.items}";
    if (c.max_usd !== undefined && !(c.max_usd >= 0)) return "max_usd must be ≥ 0";
  } else if (type === "gbrain_call") {
    if (!c.operation?.trim()) return "choose an operation";
    const args = parseGbrainArguments(c.arguments_text);
    if ("error" in args) return args.error;
  } else {
    const p = c.poll_interval_s;
    if (p !== undefined && (!Number.isFinite(p) || p < 1)) return "poll_interval_s must be ≥ 1";
  }
  return null;
}

/**
 * The editor's bag → the fields of the API step dict (without id/type/name).
 * Throws when the step cannot be saved as it stands, like the other editors, unless not `strict`.
 */
export function gbrainConfigToApi(type: GbrainStepType, cfg: GbrainStepConfig | undefined, strict = true): Record<string, unknown> {
  const problem = strict && gbrainStepProblem(type, cfg);
  if (problem) throw new Error(problem);
  const c = cfg ?? {};
  const out: Record<string, unknown> = {};
  if (c.brain?.trim()) out.brain = c.brain.trim();
  if (type === "gbrain_maintenance") {
    out.phase = (c.phase ?? "").trim();
    if (c.source_id?.trim()) out.source_id = c.source_id.trim();
    if (c.max_items !== undefined) out.max_items = c.max_items;
    if (c.max_usd_per_batch !== undefined) out.max_usd_per_batch = c.max_usd_per_batch;
    if (c.max_batches !== undefined) out.max_batches = c.max_batches;
    if (c.max_usd !== undefined) out.max_usd = c.max_usd;
    out.until_done = c.until_done !== false;
    if (c.dry_run) out.dry_run = true;
  } else if (type === "gbrain_call") {
    out.operation = (c.operation ?? "").trim();
    const args = parseGbrainArguments(c.arguments_text);
    out.arguments = "value" in args ? args.value : {};
  } else if (type === "gbrain_events") {
    out.types = (c.types ?? []).map((t) => t.trim()).filter(Boolean);
    out.poll_interval_s = c.poll_interval_s ?? GBRAIN_DEFAULT_POLL_INTERVAL_S;
    if (c.start_from) out.start_from = c.start_from;
  } else {
    out.items = (c.items ?? "").trim();
    if (c.max_usd !== undefined) out.max_usd = c.max_usd;
  }
  return out;
}

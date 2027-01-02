/**
 * `agent_input` as the agent form edits it: a few keys have a field, every
 * other key (session mode, Claude Code options, tools…) is kept as stored.
 */

import type { AgentDefinition, Runner, RuntimePool } from "./api";

type Dict = Record<string, unknown>;

/** Which adapter reads the model: they take it from different places. */
export type ModelReader =
  /** pi-cloud-agent over HTTP: `model` only. */
  | "http"
  | "claude"
  /** An ACP agent that is known not to be Claude Code, such as Codex. */
  | "other"
  /** ACP, but nothing says which agent answers. */
  | "unknown";

const ACP = "acp_config_options";
const CLAUDE = "claude_code_options";

const isClaude = (acpAgent: string) => acpAgent.toLowerCase().includes("claude");

function dictOf(value: unknown): Dict {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Dict : {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function readerOf(acpAgent: string | null | undefined): ModelReader {
  if (!acpAgent) return "unknown";
  return isClaude(acpAgent) ? "claude" : "other";
}

export type AgentTarget = Pick<AgentDefinition, "default_runtime" | "protocol" | "acp_agent" | "runner_id" | "pool_id">;

/** Who reads the model, given the machine or the pool the agent runs on (null = not known yet). */
export function modelReader(target: AgentTarget, runner: Runner | null, pool: RuntimePool | null): ModelReader {
  if (target.default_runtime === "pool") {
    const readers = new Set((pool?.members ?? []).filter((m) => m.usable).map((m) => readerOf(m.acp_agent)));
    const [only] = readers;
    return readers.size === 1 ? only : "unknown";
  }
  if (target.default_runtime === "runner") return readerOf(target.acp_agent || runner?.default_agent);
  return target.protocol === "acp" ? readerOf(target.acp_agent) : "http";
}

/**
 * The model the agent really runs with. Carrier lets a session option win over
 * Claude Code's own options, and those over `model`.
 */
export function effectiveModel(input: Dict | null | undefined, reader: ModelReader): string {
  const own = text(input?.model);
  if (!input || reader === "http") return own;
  const claude = reader === "other" ? "" : text(dictOf(input[CLAUDE]).model);
  return text(dictOf(input[ACP]).model) || claude || own;
}

/** `input` with `options.model` set, or removed when empty. An options object left empty goes too. */
function withOptionModel(input: Dict, options: string, model: string): Dict {
  const { model: _old, ...rest } = dictOf(input[options]);
  const next = model ? { ...rest, model } : rest;
  if (Object.keys(next).length) return { ...input, [options]: next };
  const { [options]: _gone, ...others } = input;
  return others;
}

/**
 * Write the model where every carrier finds it. A newer one reads `model`
 * alone; an older one gives it to Claude Code only, and every other ACP agent
 * reads just `acp_config_options.model`, so those get both.
 *
 * `changed`: the user chose another model, or another agent to run it. If not,
 * nothing moves: a model that an older carrier ignored must not start to apply
 * because someone edited the description.
 */
export function withModel(input: Dict, model: string, reader: ModelReader, changed: boolean): Dict {
  const option = text(dictOf(input[ACP]).model);
  if (reader === "http") return changed ? withOwnModel(input, model) : input;
  if (!changed) return option ? withOwnModel(input, option) : input;
  // Claude Code may refuse a full model name as a session option; it takes any as `model`.
  const asOption = reader === "other" || (reader === "unknown" && !!option);
  const next = withOptionModel(withOwnModel(input, model), ACP, asOption ? model : "");
  return reader === "other" ? next : withOptionModel(next, CLAUDE, "");
}

function withOwnModel(input: Dict, model: string): Dict {
  const { model: _old, ...rest } = input;
  return model ? { ...rest, model } : rest;
}

/** Set `key`, or remove it when there is nothing to store. */
export function withKey(input: Dict, key: string, value: unknown): Dict {
  const { [key]: _old, ...rest } = input;
  return value === undefined || value === "" ? rest : { ...rest, [key]: value };
}

/** Helm values as `key=value` lines. Nested ones have no line of their own. */
export function helmValuesText(values: Dict | null | undefined): string {
  return Object.entries(values ?? {}).filter(([, v]) => hasLine(v)).map(([k, v]) => `${k}=${v}`).join("\n");
}

const hasLine = (value: unknown) => value !== null && typeof value !== "object";

/** The lines back as values: nested ones and the type of unchanged ones are kept. */
export function parseHelmValues(lines: string, stored: Dict | null | undefined): Dict {
  const old = stored ?? {};
  const values: Dict = Object.fromEntries(Object.entries(old).filter(([, v]) => !hasLine(v)));
  for (const line of lines.split("\n")) {
    const at = line.trim().indexOf("=");
    if (at === -1) continue;
    const key = line.trim().slice(0, at).trim();
    const value = line.trim().slice(at + 1);
    values[key] = key in old && hasLine(old[key]) && String(old[key]) === value ? old[key] : value;
  }
  return values;
}

/** Keys of `agent_input` that the agent form has a field for. */
const FIELDS = ["system_prompt", "additional_instructions", "llm_provider", "model"];

/** The options an agent has besides those the form has a field for. */
export function extraConfig(input: Dict): Dict {
  return Object.fromEntries(Object.entries(input).filter(([key]) => !FIELDS.includes(key)));
}

/** The text of "Extra config" as options. Throws what to tell the user. */
export function parseExtraConfig(text: string): Dict {
  let value: unknown;
  try {
    value = text.trim() ? JSON.parse(text) : {};
  } catch {
    throw new Error("Extra config is not valid JSON.");
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error('Extra config must be a JSON object, such as {"max_steps": 100}.');
  }
  const taken = FIELDS.find((key) => key in value);
  if (taken) throw new Error(`Extra config must not contain "${taken}": it has a field of its own in this form.`);
  return value as Dict;
}

/** `input` with other options than before; what the form has a field for stays. */
export function withExtraConfig(input: Dict, extra: Dict): Dict {
  return { ...Object.fromEntries(Object.entries(input).filter(([key]) => FIELDS.includes(key))), ...extra };
}

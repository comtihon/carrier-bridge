/** The rules of the chat's admin form, without React. */
import type { ChatCaps, ChatEngine, ChatSettings, ChatToolGroup, TeamChatSettings, UserChatSettings } from "./chatApi";
import { hasCap } from "./chatUsage";

export const DEFAULT_ENGINE: ChatEngine = { kind: "llm", provider: null, model: null };

/** The first engine of a kind the admin switches to. */
export function emptyEngine(kind: ChatEngine["kind"]): ChatEngine {
  if (kind === "agent") return { kind, agent_id: "" };
  if (kind === "runtime") return { kind, runner_id: "", acp_agent: null, model: null };
  return DEFAULT_ENGINE;
}

/** What is missing before the engine can be saved; null when nothing is. */
export function engineProblem(engine: ChatEngine): string | null {
  if (engine.kind === "agent" && !engine.agent_id) return "choose an agent";
  if (engine.kind === "runtime" && !engine.runner_id && !engine.pool_id) return "choose a machine or a pool";
  return null;
}

/** Whether anything is set for the team or user. */
export function isSet(entry: TeamChatSettings | UserChatSettings): boolean {
  return ("engine" in entry && entry.engine !== null) || entry.tools !== null || hasCap(entry.caps);
}

/** What to store: entries that set nothing are left out, empty caps are none. */
export function settingsToSave(value: ChatSettings): ChatSettings {
  const clean = <T extends TeamChatSettings | UserChatSettings>(entries: T[]): T[] =>
    entries.filter(isSet).map((e) => ({ ...e, caps: hasCap(e.caps) ? e.caps : null }));
  return {
    ...value, teams: clean(value.teams), users: clean(value.users),
    prices: value.prices.map((p) => ({ ...p, model: p.model.trim() })).filter((p) => p.model),
  };
}

export const NO_CAPS: ChatCaps = { period: "month", tokens: null, cost_usd: null, messages: null };

/** Entries of `tools` that no group and no tool has (a server that is switched off, say). */
export function unknownTools(tools: string[], groups: ChatToolGroup[]): string[] {
  const known = new Set(groups.flatMap((g) => [g.id, ...g.tools.map((t) => t.name)]));
  return tools.filter((t) => !known.has(t));
}

/** Turn a whole group on or off; its single tools are then no longer listed one by one. */
export function withGroup(tools: string[], group: ChatToolGroup, on: boolean): string[] {
  const own = new Set([group.id, ...group.tools.map((t) => t.name)]);
  const others = tools.filter((t) => !own.has(t));
  return on ? [...others, group.id] : others;
}

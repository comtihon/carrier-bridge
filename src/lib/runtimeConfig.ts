import type { AgentSummary, Runner, RunnerUpdateRequest, Visibility } from "./api";
import { isRoleAgent } from "./agentUsage";
import { autoUpdateOf } from "./runners";

/** The form of a machine's configuration window: what it holds and what saving it changes. */

/** An agent the machine offers, or offered while a limit was set for it. */
export interface MachineAgent {
  name: string;
  onMachine: boolean;
  /** Its own carrier agent(s): what the tick stands for. */
  own: MachineDefinition[];
  /** Agents with a prompt of their own that run on it: never removed from here. */
  roles: MachineDefinition[];
}

export interface MachineDefinition {
  id: string;
  name: string;
  /** Null: no limit of its own, or not known. */
  limit: number | null;
  removable: boolean;
}

export interface RuntimeDraft {
  name: string;
  visibility: Visibility;
  teamId: string;
  /** By machine agent name, as typed; "" = no limit. */
  limits: Record<string, string>;
  /** Machine agents that are carrier agents. */
  added: string[];
  autoUpdate: boolean;
}

export interface RuntimeChanges {
  patch: RunnerUpdateRequest;
  add: string[];
  /** Ids of the carrier agents to delete. */
  remove: string[];
}

export function machineAgents(runner: Runner, summaries: AgentSummary[]): MachineAgent[] {
  const byId = new Map(summaries.map((a) => [a.id, a]));
  const capped = Object.keys(runner.agent_concurrency ?? {}).filter((a) => !runner.agents.includes(a));
  return [...runner.agents, ...capped].map((name) => {
    // A definition without an agent name runs the machine's default agent.
    const here = runner.agent_definitions.filter((d) => (d.acp_agent ?? runner.default_agent) === name);
    const definitions = here.map((d) => {
      const summary = byId.get(d.id);
      return {
        role: !!summary && isRoleAgent(summary),
        definition: {
          id: d.id, name: d.name || d.id, limit: summary?.max_concurrency ?? null,
          // Without its summary nobody can tell whether it is more than the machine's agent.
          removable: !!summary && summary.can_edit !== false && !summary.source,
        },
      };
    });
    return {
      name,
      onMachine: runner.agents.includes(name),
      own: definitions.filter((d) => !d.role).map((d) => d.definition),
      roles: definitions.filter((d) => d.role).map((d) => d.definition),
    };
  });
}

export function runtimeDraftOf(runner: Runner, agents: MachineAgent[]): RuntimeDraft {
  return {
    name: runner.name,
    visibility: runner.visibility ?? "private",
    teamId: runner.team_id ?? "",
    limits: Object.fromEntries(Object.entries(runner.agent_concurrency ?? {}).map(([a, n]) => [a, String(n)])),
    added: agents.filter((a) => a.own.length > 0).map((a) => a.name),
    autoUpdate: autoUpdateOf(runner),
  };
}

/** The limit as typed: null = none, undefined = not a limit. */
export function parseLimit(text: string | undefined): number | null | undefined {
  if (!text?.trim()) return null;
  const n = Number(text);
  return Number.isInteger(n) && n >= 1 ? n : undefined;
}

/** Only what differs from the machine as it is now, so saving twice changes nothing. */
export function runtimeChanges(runner: Runner, agents: MachineAgent[], draft: RuntimeDraft, picksTeam: boolean): RuntimeChanges {
  const patch: RunnerUpdateRequest = {};
  const name = draft.name.trim();
  if (name && name !== runner.name) patch.name = name;
  const newTeam = picksTeam && draft.visibility === "team" && !!draft.teamId && draft.teamId !== runner.team_id;
  if (draft.visibility !== (runner.visibility ?? "private") || newTeam) {
    patch.visibility = draft.visibility;
    if (picksTeam && draft.visibility === "team" && draft.teamId) patch.team_id = draft.teamId;
  }
  const limits: Record<string, number | null> = {};
  for (const { name: agent } of agents) {
    const wanted = parseLimit(draft.limits[agent]);
    if (wanted !== undefined && wanted !== (runner.agent_concurrency?.[agent] ?? null)) limits[agent] = wanted;
  }
  if (Object.keys(limits).length > 0) patch.agent_concurrency = limits;
  if (draft.autoUpdate !== autoUpdateOf(runner)) patch.proxy_auto_update = draft.autoUpdate;
  const ticked = new Set(draft.added);
  return {
    patch,
    add: agents.filter((a) => a.onMachine && a.own.length === 0 && ticked.has(a.name)).map((a) => a.name),
    remove: agents.filter((a) => !ticked.has(a.name)).flatMap((a) => a.own.map((d) => d.id)),
  };
}

export function hasChanges({ patch, add, remove }: RuntimeChanges): boolean {
  return Object.keys(patch).length + add.length + remove.length > 0;
}

/** Carrier agents whose own limit is lower than the machine's, so that it is the one that counts. */
export function lowerLimits(agent: MachineAgent, machineLimit: number | null): MachineDefinition[] {
  return [...agent.own, ...agent.roles].filter((d) => d.limit !== null && (machineLimit === null || d.limit < machineLimit));
}

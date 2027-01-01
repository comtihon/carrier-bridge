/**
 * Which concurrency limits a step of the graph is subject to, and whether they
 * hold it up. A step without a limit (an agent that scales) has none.
 */
import type { AgentSummary, Runner, RuntimePool } from "@/lib/api";
import type { ConcurrencyLimit, ConcurrencyLimits } from "@/lib/concurrencyApi";
import { limitLabel } from "@/lib/concurrencyStages";
import type { EditableNodeConfig } from "@/lib/types";
import type { RuntimeSelection } from "@/lib/agentUsage";

/** What tells where an agent runs. All of it may be incomplete: a caller sees only what they may. */
export interface RuntimeDirectory {
  agents: Pick<AgentSummary, "id" | "default_runtime" | "runner_id" | "acp_agent" | "pool_id">[];
  runners: Pick<Runner, "id" | "default_agent">[];
  pools: Pick<RuntimePool, "id" | "members">[];
}

export interface StepLoad {
  /** `free`: limited, with slots left. `full`: no slot left. `jammed`: and others wait for one. */
  level: "free" | "full" | "jammed";
  /** E.g. "2 of 2 in use, 3 waiting, 1 of them from other workflows". */
  words: string;
  /** What is limited, e.g. "Codex on build-box". */
  name: string;
}

/** The limits a run must pass together to work at a step: one way the step can be done. */
type Route = ConcurrencyLimit[];

const isBlocked = (limit: ConcurrencyLimit) => limit.used >= limit.limit || limit.queue.length > 0;

/** Who waits and holds, in words; `workflowId` is the workflow on screen. */
export function loadWords(limit: ConcurrencyLimit, workflowId: string): string {
  const parts = [`${limit.used} of ${limit.limit} in use`];
  if (limit.queue.length > 0) parts.push(`${limit.queue.length} waiting`);
  const hidden = limit.queue.filter((waiter) => waiter.hidden).length;
  const others = limit.queue.filter((waiter) => !waiter.hidden && waiter.workflow_id !== workflowId).length;
  if (others > 0) parts.push(`${others} of them from other workflows`);
  if (hidden > 0) parts.push(`${hidden} of them private`);
  return parts.join(", ");
}

export function limitLoad(limit: ConcurrencyLimit, workflowId: string): StepLoad {
  return {
    level: limit.queue.length > 0 ? "jammed" : isBlocked(limit) ? "full" : "free",
    words: loadWords(limit, workflowId),
    name: limitLabel(limit),
  };
}

function runtimeLimit(
  limits: ConcurrencyLimits, directory: RuntimeDirectory, runnerId: string | null | undefined, acpAgent: string | null | undefined,
): ConcurrencyLimit[] {
  if (!runnerId) return [];
  const usual = directory.runners.find((runner) => runner.id === runnerId)?.default_agent ?? null;
  const named = (agent: string | null | undefined) => agent || usual;
  return limits.runtimes.filter((limit) => limit.runner_id === runnerId && named(limit.acp_agent) === named(acpAgent));
}

/** The ways one agent can get to work: one, or one for each member of a pool. */
function agentRoutes(
  agentId: string, chosen: RuntimeSelection | undefined, limits: ConcurrencyLimits, directory: RuntimeDirectory,
): Route[] {
  const agent = directory.agents.find((a) => a.id === agentId);
  const own = limits.agents.filter((limit) => limit.agent_id === agentId);
  const kind = chosen && chosen.kind !== "default" ? chosen.kind : agent?.default_runtime;
  const from = chosen && chosen.kind !== "default" ? chosen : agent;
  if (kind === "runner") return [[...own, ...runtimeLimit(limits, directory, from?.runner_id, from?.acp_agent)]];
  if (kind !== "pool") return [own];
  const members = directory.pools.find((pool) => pool.id === from?.pool_id)?.members.filter((member) => member.usable) ?? [];
  if (members.length === 0) return [own];
  return members.map((member) => {
    const machine = directory.agents.find((a) => a.id === member.agent_id);
    return [...own, ...runtimeLimit(limits, directory, machine?.runner_id, machine?.acp_agent)];
  });
}

function stepRoutes(node: EditableNodeConfig, limits: ConcurrencyLimits, directory: RuntimeDirectory): Route[] {
  const agents = node.dynamic?.agent_pool.map(({ agent_id, runtime }) => ({ agent_id, runtime }))
    ?? (node.agent_id ? [{ agent_id: node.agent_id, runtime: node.runtime }] : []);
  return agents.flatMap(({ agent_id, runtime }) => agentRoutes(agent_id, runtime, limits, directory));
}

/** Limits that runs hold or wait for at this very step: they tell what the definition alone does not. */
function limitsInUse(stepId: string, workflowId: string, limits: ConcurrencyLimits): ConcurrencyLimit[] {
  return [...limits.agents, ...limits.runtimes].filter((limit) =>
    [...limit.holders, ...limit.queue].some((entry) => entry.step_id === stepId && entry.workflow_id === workflowId));
}

const tightness = (limit: ConcurrencyLimit) => limit.queue.length * 1000 + limit.used / Math.max(1, limit.limit);

/**
 * How loaded the limits of a step are; null for a step without any. With several
 * ways to do the step (a pool, several agents) it is held up only when none is free.
 */
export function stepLoad(
  node: EditableNodeConfig, workflowId: string, limits: ConcurrencyLimits | null | undefined, directory: RuntimeDirectory,
): StepLoad | null {
  if (!limits) return null;
  const known = stepRoutes(node, limits, directory);
  const limited = known.some((route) => route.length > 0);
  const routes = limited ? known : [limitsInUse(node.id, workflowId, limits)];
  const passed = [...new Set(routes.flat())].sort((a, b) => tightness(b) - tightness(a));
  if (passed.length === 0) return null;
  const heldUp = routes.every((route) => route.some(isBlocked));
  const waitsHere = passed.find((limit) =>
    limit.queue.some((entry) => entry.step_id === node.id && entry.workflow_id === workflowId));
  if (heldUp || waitsHere) return limitLoad(waitsHere ?? passed[0], workflowId);
  // Some way is free: say how much of it is left, not how full another is.
  const free = routes.find((route) => route.length > 0 && !route.some(isBlocked));
  return free ? limitLoad([...free].sort((a, b) => tightness(b) - tightness(a))[0], workflowId) : null;
}

/** The workflow's own limit: how many of its runs may work at once. */
export function workflowLoad(workflowId: string, limits: ConcurrencyLimits | null | undefined): StepLoad | null {
  const limit = limits?.workflows.find((l) => l.workflow_id === workflowId);
  return limit ? { ...limitLoad(limit, workflowId), name: "Runs of this workflow at once" } : null;
}

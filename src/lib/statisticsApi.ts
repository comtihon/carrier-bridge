/** Answers of `GET /api/v1/statistics/…`: usage of what the caller may see. */
import { request } from "./api";
import type { RiskLevel } from "./datasourceRisk";
import type { Period, StatsHead, Tokens } from "./statistics";

/** `name: null` with `deleted: true`: it is gone; only super admins are told. */
interface Named {
  id: string;
  name: string | null;
  deleted?: boolean;
}

export interface AgentStats extends StatsHead {
  active_now: number;
  /** Of all agents, also those not named to the caller. */
  tokens: Tokens;
  agents: (Named & { builtin?: boolean; tokens: Tokens; steps: number; failed: number; workflows: number; active_now: number })[];
}

export interface RunTotals {
  runs: number;
  succeeded: number;
  failed: number;
  cancelled: number;
  rejected: number;
  average_seconds: number | null;
}

export interface RunStats extends StatsHead {
  /** Runs were counted further back than tokens. */
  runs_since: string | null;
  totals: RunTotals;
  active_now: number;
  bucket: "hour" | "day";
  series: { at: string; succeeded: number; failed: number; other: number }[];
  tokens: Tokens;
  tokens_by_workflow: (Named & { tokens: Tokens; runs: number })[];
}

export interface DatasourceStat extends Named {
  kind: string | null;
  risk: RiskLevel | null;
  cluster: string | null;
  cluster_override: string | null;
  bytes_in: number;
  bytes_out: number;
  calls: number;
  failed: number;
  workflows: number;
}

export interface DatasourceStats extends StatsHead {
  totals: { bytes_in: number; bytes_out: number; calls: number };
  datasources: DatasourceStat[];
  clusters: { name: string; datasource_ids: string[]; bytes_in: number; bytes_out: number }[];
}

export interface EventStat {
  id: string;
  name: string | null;
  topic: string | null;
  received: number;
  started: number;
  per_hour: number;
  last_hour: number;
  /** Workflows it triggers that the caller may see. */
  workflows: string[];
}

export interface EventStats extends StatsHead {
  totals: { received: number; per_hour: number; last_hour: number };
  events: EventStat[];
  workflows: { id: string; name: string; agents: string[] }[];
  agents: { id: string; name: string }[];
}

export interface RuntimeUse {
  runs: number;
  steps: number;
  tokens: Tokens;
}

export interface RuntimeStat extends RuntimeUse {
  key: string;
  kind: "local" | "docker" | "k8s" | "runner" | "pool";
  id: string | null;
  name: string | null;
  deleted?: boolean;
  workflows: number;
  agents: number;
  members: (RuntimeUse & { agent_id: string | null; agent_name: string | null; runner_id: string | null; runner_name: string | null })[];
  /** What a machine did as a member of pools; already counted in the pools' rows. */
  via_pools: RuntimeUse | null;
}

export interface RuntimeStats extends StatsHead {
  runtimes: RuntimeStat[];
}

export interface RuntimeUsageStats extends StatsHead {
  workflows: (Named & { runs: number; tokens: Tokens })[];
  agents: (Named & { steps: number; tokens: Tokens })[];
}

export interface TeamStats extends StatsHead {
  team: { id: string; name: string };
  can_see_people: boolean;
  counts: { members: number; agents: number; workflows: number; scripts: number; datasources: number; events: number };
  runs: RunTotals;
  tokens: Tokens;
  chat_tokens: Tokens;
  agents: (Named & { tokens: Tokens; steps: number })[];
  workflows: (Named & { tokens: Tokens; runs: number })[];
  /** Null for anyone but the team's admins and super admins. */
  people: { sub: string; name: string | null; role: string; runs: number; tokens: Tokens; chat_tokens: Tokens }[] | null;
}

/** `path` after `/statistics/`, its ids already encoded; it may have a query of its own. */
export async function getStatistics<T extends StatsHead>(path: string, period: Period, includeSystem: boolean): Promise<T> {
  const query = `period=${period}${includeSystem ? "" : "&include_system=false"}`;
  return request<T>(`/statistics/${path}${path.includes("?") ? "&" : "?"}${query}`);
}

/** What to call an item in a list; a deleted one has only its id left. */
export function statName(item: { id?: string | null; name: string | null; deleted?: boolean }): string {
  if (item.name) return item.name;
  return item.deleted ? `Deleted (${item.id ?? "unknown"})` : item.id ?? "Unknown";
}

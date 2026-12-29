/** Concurrency limits of workflows, agents and runtimes: `/concurrency/limits`. */
import { isApiStatus, request, type ConcurrencyEntry } from "./api";

/** The stages a run passes, in this order. */
export type LimitKind = "workflow" | "agent" | "runtime";

export interface LimitEntry extends ConcurrencyEntry {
  workflow_name?: string | null;
}

export interface LimitHolder extends LimitEntry {
  acquired_at: string | null;
}

export interface LimitWaiter extends LimitEntry {
  /** 1-based place in the queue. */
  position: number;
  enqueued_at: string | null;
}

/** The item a limit is set on. */
export interface LimitSource {
  /** `agent` for a runtime: an agent's own, lower limit counts there. */
  type: "workflow" | "agent" | "runner";
  /** Null, like the name, when the caller may not see the item. */
  id: string | null;
  name: string | null;
  field: string;
  /** The definition repository that manages the item. */
  repo: string | null;
  /** Set by the upgrade, from the limits these agents had. */
  copied_from: { agents: { id: string; name: string }[]; hidden: number; at: string } | null;
}

export interface ConcurrencyLimit {
  key: string;
  kind: LimitKind;
  name: string;
  workflow_id: string | null;
  agent_id: string | null;
  runner_id: string | null;
  runner_name: string | null;
  /** Null: the agent the machine starts by default. */
  acp_agent: string | null;
  limit: number;
  /** May exceed the limit for a while, e.g. after it was lowered. */
  used: number;
  holders: LimitHolder[];
  queue: LimitWaiter[];
  source: LimitSource;
  can_edit: boolean;
}

export interface ConcurrencyLimits {
  workflows: ConcurrencyLimit[];
  agents: ConcurrencyLimit[];
  runtimes: ConcurrencyLimit[];
}

export type NewLimit =
  | { kind: "workflow"; workflow_id: string; limit: number }
  | { kind: "agent"; agent_id: string; limit: number }
  | { kind: "runtime"; runner_id: string; acp_agent: string; limit: number };

const LIMITS = "/concurrency/limits";
const limitPath = (key: string) => `${LIMITS}/${encodeURIComponent(key)}`;

/** Every limit the caller can see; null on a carrier without them. */
export async function listConcurrencyLimits(): Promise<ConcurrencyLimits | null> {
  try {
    return await request<ConcurrencyLimits>(LIMITS);
  } catch (err) {
    if (isApiStatus(err, 404)) return null;
    throw err;
  }
}

export async function createConcurrencyLimit(body: NewLimit): Promise<ConcurrencyLimit> {
  return request<ConcurrencyLimit>(LIMITS, { method: "POST", body: JSON.stringify(body) });
}

export async function updateConcurrencyLimit(key: string, limit: number): Promise<ConcurrencyLimit> {
  return request<ConcurrencyLimit>(limitPath(key), { method: "PUT", body: JSON.stringify({ limit }) });
}

export async function deleteConcurrencyLimit(key: string): Promise<void> {
  await request<void>(limitPath(key), { method: "DELETE" });
}

import type { Entry, ItemStatus, Plan, PlanItem, PlanSummary, SessionView } from "../client";

type Kind<K extends Entry["kind"]> = Extract<Entry, { kind: K }>;
type Common = "id" | "pos" | "at" | "rev" | "plan_item" | "blob";
/** What an entry is about, without what the server adds. */
export type Content = { [K in Entry["kind"]]: Omit<Kind<K>, Common> }[Entry["kind"]];

export const START = Date.UTC(2026, 0, 1, 9);

export function makeEntry(pos: number, content: Content, plan_item: string | null = null): Entry {
  const at = new Date(START + pos * 1_000).toISOString();
  return { id: `e${pos}`, pos, at, rev: 1, plan_item, blob: null, ...content };
}

export function makeItem(id: string, title: string, more: Partial<PlanItem> = {}): PlanItem {
  return {
    id,
    parent: null,
    title,
    details: "",
    done_when: "",
    status: "pending",
    result: null,
    reason: null,
    question: null,
    files: [],
    commits: [],
    first_pos: null,
    last_pos: null,
    ...more,
  };
}

/** The item of a run the assistant started. */
export function makeWork(id: string, run_id: string, title: string, more: Partial<PlanItem> = {}): PlanItem {
  return makeItem(id, title, { run_id, ...more });
}

/** A job of the work `parent`. */
export function makeJob(
  id: string,
  parent: string,
  run_id: string,
  title: string,
  agent: { id: string; name: string },
  more: Partial<PlanItem> = {},
): PlanItem {
  return makeItem(id, title, { parent, run_id, job_id: `job-${id}`, agent, ...more });
}

export function makePlan(goal: string, items: PlanItem[]): Plan {
  return { id: "demo", goal, rev: 1, items, history: [] };
}

const isActive = (status: ItemStatus) => status === "in_progress" || status === "needs_human";

export function summarize({ items }: Plan): PlanSummary {
  const count = (status: ItemStatus) => items.filter((item) => item.status === status).length;
  const hasActiveChild = (id: string) => items.some((item) => item.parent === id && isActive(item.status));
  const current = items.find((item) => isActive(item.status) && !hasActiveChild(item.id));
  return {
    total: items.length,
    pending: count("pending"),
    in_progress: count("in_progress"),
    done: count("done"),
    cancelled: count("cancelled"),
    needs_human: count("needs_human"),
    current: current ? { id: current.id, title: current.title, status: current.status } : null,
  };
}

/** A session with the assistant: it has no agent. */
export const ASSISTANT: Partial<SessionView> = { agent: null, assistant: true, visibility: "private" };

export function makeSession(plan: Plan, more: Partial<SessionView> = {}): SessionView {
  const at = new Date(START).toISOString();
  return {
    id: plan.id,
    title: "Demo",
    project: "carrier",
    agent: { id: "claude", model: null, effort: null },
    state: "idle",
    last_seen: {},
    open_entries: [],
    created_at: at,
    updated_at: at,
    rev: 1 + plan.rev,
    goal: plan.goal,
    plan_summary: summarize(plan),
    ...more,
  };
}

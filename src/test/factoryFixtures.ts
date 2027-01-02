/** Runs, limits and workflows for the tests of the factory view. */
import type { ConcurrencyLimit, LimitHolder, LimitWaiter } from "@/lib/concurrencyApi";
import type { EditableNodeConfig, EditableWorkflowDefinition, StepStatus, WorkflowRun } from "@/lib/types";

/** A run as a list returns it; `steps` maps step ids to their states. */
export function makeRun(
  id: string, steps: Record<string, StepStatus | undefined> = {}, over: Partial<WorkflowRun> = {},
): WorkflowRun {
  return {
    id, workflow_id: "wf", workflow_name: "Review", user_request: `Request ${id}`, status: "running",
    steps: Object.entries(steps).map(([step, status]) => ({ id: step, type: "agent", name: step, status })),
    approval_status: "not_required", approval_gates: [], tool_call_results: [], llm_agent_results: [], action_results: [],
    execution_results: [], intermediate_outputs: {}, metadata: {}, partial: true,
    created_at: "2027-01-01T10:00:00Z", updated_at: "2027-01-01T10:05:00Z", ...over,
  };
}

const entry = { id: "e", run_id: null, step_id: null, agent_id: null, workflow_id: null, hidden: false };

export const holder = (runId: string | null, over: Partial<LimitHolder> = {}): LimitHolder => ({
  ...entry, id: `h-${runId}`, run_id: runId, workflow_id: runId ? "wf" : null, hidden: !runId, acquired_at: "2027-01-01T10:01:00Z", ...over,
});

export const waiter = (runId: string | null, position: number, over: Partial<LimitWaiter> = {}): LimitWaiter => ({
  ...entry, id: `w-${runId}-${position}`, run_id: runId, workflow_id: runId ? "wf" : null, hidden: !runId, position,
  enqueued_at: "2027-01-01T10:02:00Z", ...over,
});

export function makeLimit(kind: ConcurrencyLimit["kind"], id: string, over: Partial<ConcurrencyLimit> = {}): ConcurrencyLimit {
  return {
    key: `${kind}:${id}`, kind, name: id, limit: 2, used: over.holders?.length ?? 0, holders: [], queue: [], can_edit: false,
    workflow_id: kind === "workflow" ? id : null, agent_id: kind === "agent" ? id : null, runner_id: kind === "runtime" ? id : null,
    runner_name: null, acp_agent: null,
    source: { type: kind === "runtime" ? "runner" : kind, id, name: id, field: "max_concurrency", repo: null, copied_from: null },
    ...over,
  };
}

export const makeNode = (id: string, over: Partial<EditableNodeConfig> = {}): EditableNodeConfig => ({
  id, name: id, type: "langgraph-agent", ...over,
});

/** A workflow of the given steps and `a>b` edges. */
export function makeWorkflow(
  nodes: Array<string | EditableNodeConfig>, edges: string[] = [], over: Partial<EditableWorkflowDefinition> = {},
): EditableWorkflowDefinition {
  return {
    id: "wf", name: "Review",
    nodes: nodes.map((node) => (typeof node === "string" ? makeNode(node) : node)),
    edges: edges.map((edge) => {
      const [source, target] = edge.split(">");
      return { id: edge, source, target };
    }),
    ...over,
  };
}

/** Steps of a large workflow, each with those it can lead to: many checks, loops, and side ways that tell somebody and end. */
const CROWDED = `
  order: open_order
  open_order: check_address
  check_address: price
  price: priced
  priced: correct, correct, stock
  stock: in_stock
  in_stock: tell_customer, price, count_again, bake, price, tell_sold_out
  count_again: counted
  counted: stock, tell_customer, price, tell_storage, correct, ask_supplier
  second_count: still_missing
  still_missing: price, price, tell_storage, tell_buyer, reorder, ask
  tell_storage: desk
  ask_supplier: answered
  answered: stock, reorder, tell_customer, price, stock, correct
  reorder: ordered
  ordered: tell_later, tell_customer, price, tell_buyer, tell_supplier
  tell_later: later
  later:
  bake: taste, correct, ask
  correct: check_recipe, taste, second_count
  check_recipe: checked
  checked: recipe_review, price, correct, tell_baker
  recipe_review: new_recipe, correct, tell_reviewer
  new_recipe: stored
  stored: price, tell_archive
  taste: tasted
  tasted: price, price, tell_customer, pack, tell_sold_out
  pack: send
  send: sent
  sent: price, tell_driver
  tell_driver: desk
  tell_customer: desk
  tell_supplier: desk
  tell_buyer: desk
  tell_baker: desk
  tell_archive: desk
  tell_reviewer: desk
  tell_sold_out: desk
  ask: desk
  desk:`.trim().split("\n").map((line) => {
  const [id, targets] = line.trim().split(":");
  return { id, targets: targets.split(",").map((target) => target.trim()).filter(Boolean) };
});

/** The way most runs of it take. */
export const CROWDED_MAIN = [
  "order", "open_order", "check_address", "price", "priced", "stock", "in_stock", "bake", "taste", "tasted", "pack", "send", "sent",
];

/** A workflow that outgrew its places in the editor: rows of six, and some steps on top of others. */
export function makeCrowdedWorkflow(): EditableWorkflowDefinition {
  const place = (i: number) => ({ x: 20 + (i % 6) * 185, y: 60 + Math.floor(i / 6) * 120 });
  return makeWorkflow(
    CROWDED.map(({ id }) => makeNode(id, id === "sent" ? { end_routes: [{ index: 0 }] } : {})),
    CROWDED.flatMap(({ id, targets }) => targets.map((target) => `${id}>${target}`)),
    { layout: Object.fromEntries(CROWDED.map(({ id }, i) => [id, place(i < 24 ? i : i - 12)])) },
  );
}

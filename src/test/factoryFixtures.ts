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

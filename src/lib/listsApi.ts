/** Stars, who may approve what, and the runs that wait for a decision. */
import { listApprovals, listWorkflowRuns, request } from "./api";
import type { ApprovalCaseSummary, ApprovalLevel, WorkflowRun } from "./types";

/** Star or unstar a workflow, for the caller only. */
export async function setWorkflowStar(id: string, starred: boolean): Promise<void> {
  await request<void>(`/workflows/${encodeURIComponent(id)}/star`, { method: starred ? "PUT" : "DELETE" });
}

/** Super admins: which approvals a user may answer. */
export async function setUserApprovals(sub: string, level: ApprovalLevel): Promise<void> {
  await request<unknown>(`/users/${encodeURIComponent(sub)}/approvals`, {
    method: "PUT",
    body: JSON.stringify({ level }),
  });
}

/** As many as the backend counts for the shield, and as it lists cases at once. */
const MOST = 200;

/**
 * Runs that wait for a decision of the caller. A run held by a data source
 * call is left out: its approval case is listed on its own.
 */
export async function listRunsToApprove(): Promise<WorkflowRun[]> {
  const { runs } = await listWorkflowRuns(MOST, 0, undefined, undefined, { status: "waiting_approval" });
  return runs.filter((run) => run.can_approve === true && run.interrupt_payload?.type !== "datasource_approval");
}

/** One thing that waits for the user: a held data source call, or a run at an approval step. */
export type WaitingApproval = {
  key: string;
  workflow: string;
  step: string;
  /** What is asked, in one line. */
  ask: string;
  since: string;
} & ({ kind: "case"; item: ApprovalCaseSummary } | { kind: "run"; runId: string });

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);

/** What a waiting run asks: its questions, or the fields its approval step shows. */
export function runAsk(run: WorkflowRun): string {
  const { type, questions, ...fields } = run.interrupt_payload ?? {};
  const asked = run.pending_question?.question
    ?? (Array.isArray(questions) ? questions.map(text).filter(Boolean).join(" ") : null);
  if (asked) return asked;
  const stuck = type === "stuck" ? text(fields.question) : null;
  if (stuck) return stuck;
  const shown = type === "waiting_agent" ? [] : Object.entries(fields).flatMap(([key, value]) => {
    const line = text(value);
    return line ? [`${key.replace(/_/g, " ")}: ${line}`] : [];
  });
  return shown.join(" · ") || run.user_request || "Approve or reject the next step";
}

function caseAsk(item: ApprovalCaseSummary): string {
  const rows = item.affected_rows === 1 ? "1 row" : `${item.affected_rows.toLocaleString()} rows`;
  return `${item.operation} on ${item.datasource_name || item.datasource_id}: ${rows}`;
}

export interface WaitingApprovals {
  /** The one that waits longest first. */
  items: WaitingApproval[];
  /** Cases beyond those the backend lists at once. */
  more: number;
  /** Why a part is missing; the other part is still listed. */
  error: string | null;
}

/** Everything the shield counts. `withRuns` is false for a backend that does not say whose a run is to answer. */
export async function listWaitingApprovals(withRuns: boolean): Promise<WaitingApprovals> {
  const [cases, runs] = await Promise.allSettled([
    listApprovals({ status: "pending", limit: MOST, view: "summary" }),
    withRuns ? listRunsToApprove() : Promise.resolve([]),
  ]);
  const items: WaitingApproval[] = [
    ...(cases.status === "fulfilled" ? cases.value.items : []).map((item) => ({
      kind: "case" as const, key: `case:${item.id}`, item, since: item.created_at, ask: caseAsk(item),
      workflow: item.workflow_name || item.workflow_id || "No workflow", step: item.step_id || (item.surface === "mcp" ? "agent tool call" : ""),
    })),
    ...(runs.status === "fulfilled" ? runs.value : []).map((run) => ({
      kind: "run" as const, key: `run:${run.id}`, runId: run.id, since: run.updated_at || run.created_at, ask: runAsk(run),
      workflow: run.workflow_name, step: run.steps.find((s) => s.id === run.current_step)?.name || run.current_step || "",
    })),
  ];
  const failed = [cases, runs].find((result) => result.status === "rejected");
  return {
    items: items.sort((a, b) => Date.parse(a.since) - Date.parse(b.since)),
    more: cases.status === "fulfilled" ? Math.max(0, cases.value.total - cases.value.items.length) : 0,
    error: !failed ? null : failed.reason instanceof Error ? failed.reason.message : "Failed to load approvals",
  };
}

/** Stars, who may approve what, and the runs that wait for a decision. */
import { listWorkflowRuns, request } from "./api";
import type { ApprovalLevel, WorkflowRun } from "./types";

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

/** As many as the backend counts for the shield. */
const MOST_RUNS = 200;

/**
 * Runs that wait for a decision of the caller. A run held by a data source
 * call is left out: its approval case is listed on its own.
 */
export async function listRunsToApprove(): Promise<WorkflowRun[]> {
  const { runs } = await listWorkflowRuns(MOST_RUNS, 0, undefined, undefined, { status: "waiting_approval" });
  return runs.filter((run) => run.can_approve === true && run.interrupt_payload?.type !== "datasource_approval");
}

/** The runs that passed a step, and the one-line search over them. */
import type { StepStatus, WorkflowRun } from "@/lib/types";

const PASSED: ReadonlySet<StepStatus> = new Set<StepStatus>(["finished", "failed", "skipped"]);

/** How the run left the step; null when it has not (yet), or was recorded without step states. */
export function passedAs(run: WorkflowRun, stepId: string): StepStatus | null {
  const status = run.steps?.find((step) => step.id === stepId)?.status;
  return status && PASSED.has(status) ? status : null;
}

/** The ways people write a date, so that "2027-01-05", "5 Jan", "Jan 5" and "1/5/2027" all find it. */
function dateForms(iso: string, locale?: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const two = (n: number) => String(n).padStart(2, "0");
  const day = date.getDate();
  const month = date.toLocaleString("en", { month: "short" });
  return [
    `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(day)} ${two(date.getHours())}:${two(date.getMinutes())}`,
    `${day} ${month} ${date.getFullYear()}`, `${month} ${day}`, date.toLocaleString(locale),
  ].join(" ");
}

/** Whether every word of the search is in the run's date, name, id or input. */
export function matchesRun(run: WorkflowRun, search: string): boolean {
  const text = `${dateForms(run.created_at)} ${run.workflow_name} ${run.id} ${run.user_request}`.toLowerCase();
  return search.toLowerCase().split(/\s+/).every((word) => text.includes(word));
}

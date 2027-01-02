import type { ItemStatus, PlanItem, Work } from "../client";

/** A job can fail. The wire has no word for that: it is `cancelled`, and its reason says so. */
export type ShownStatus = ItemStatus | "failed";

const FAILED = "failed:";

/** An item that stands for a whole run. Its jobs are the items below it. */
export const isWork = ({ run_id, job_id }: PlanItem): boolean => !!run_id && !job_id;

/** What there is to do. A work is no more than its jobs, so it does not count besides them. */
export const jobsOf = (items: readonly PlanItem[]): PlanItem[] => items.filter((item) => !isWork(item));

export function shownStatus(item: PlanItem, work: readonly Work[]): ShownStatus {
  if (item.status !== "cancelled") return item.status;
  const hasFailed = isWork(item)
    ? work.some(({ run_id, status }) => run_id === item.run_id && status === "failed")
    : item.reason?.startsWith(FAILED);
  return hasFailed ? "failed" : "cancelled";
}

export const reasonOf = ({ reason }: PlanItem): string | null =>
  reason?.startsWith(FAILED) ? reason.slice(FAILED.length).trim() : reason;

/** What a work wants approved. Such a text begins with the title of the work, others are questions: `null`. */
export const approvalOf = (title: string, text: string): string | null =>
  text.startsWith(`${title}\n`) ? text.slice(title.length).trim() : null;

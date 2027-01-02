import type { Plan, SessionView } from "../client";
import { SESSION } from "./looks";
import { approvalOf, isWork, jobsOf, shownStatus } from "./plan";
import { Status } from "./Status";

interface HeaderProps {
  session: SessionView;
  plan: Plan;
  isPlanOpen: boolean;
  onTogglePlan: () => void;
  onShowQuestion: () => void;
}

/** A plain question has none, and then no room is taken for it. */
export const hasPlan = ({ plan_summary, work = [] }: SessionView): boolean => plan_summary.total > 0 || work.length > 0;

/** What this session is about, where it is, and what it needs from the user. */
export function Header({ session, plan, isPlanOpen, onTogglePlan, onShowQuestion }: HeaderProps) {
  const { current } = session.plan_summary;
  const look = SESSION[session.state];
  const jobs = jobsOf(plan.items);
  const done = jobs.filter((item) => item.status === "done").length;
  return (
    <header className="cc-header">
      <div className="cc-title">
        <h2>{session.title === "" ? "New chat" : session.title}</h2>
        <span role="status">
          <Status look={look} status={look.status} />
        </span>
      </div>
      {session.goal !== "" && <p>Goal: {session.goal}</p>}
      {current && <p>Now: {current.title}</p>}
      {session.state === "needs_you" && (
        <p className="cc-needs">
          <span className="cc-needed">Needed from you{neededFor(plan)}</span>
          <button type="button" onClick={onShowQuestion}>
            Go to the question
          </button>
        </p>
      )}
      {hasPlan(session) && (
        <div className="cc-progress">
          {jobs.length > 0 && (
            <>
              <span className="cc-segments" aria-hidden="true">
                {jobs.map((item) => (
                  <span key={item.id} data-status={shownStatus(item, session.work ?? [])} />
                ))}
              </span>
              <span>
                {done} of {jobs.length} done
              </span>
            </>
          )}
          <button type="button" className="cc-plan-toggle" aria-expanded={isPlanOpen} onClick={onTogglePlan}>
            Plan
          </button>
        </div>
      )}
    </header>
  );
}

/** What the first item that waits asks, and for which work. */
function neededFor({ items }: Plan): string {
  const asking = items.find((item) => item.status === "needs_human" && item.question);
  if (!asking?.question) return ": an answer";
  const work = items.find((item) => isWork(item) && item.run_id === asking.run_id);
  if (!work) return `: ${asking.question}`;
  const what = approvalOf(work.title, asking.question) === null ? asking.question : "your approval";
  return ` for “${work.title}”: ${what}`;
}

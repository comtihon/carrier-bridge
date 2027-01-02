import type { Plan, SessionView } from "../client";
import { SESSION } from "./looks";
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
  const { current, done, total } = session.plan_summary;
  const look = SESSION[session.state];
  const question = plan.items.find((item) => item.status === "needs_human")?.question;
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
          <span>Needed from you: {question ?? "an answer"}</span>
          <button type="button" onClick={onShowQuestion}>
            Go to the question
          </button>
        </p>
      )}
      {hasPlan(session) && (
        <div className="cc-progress">
          {total > 0 && (
            <>
              <span className="cc-segments" aria-hidden="true">
                {plan.items.map((item) => (
                  <span key={item.id} data-status={item.status} />
                ))}
              </span>
              <span>
                {done} of {total} done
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

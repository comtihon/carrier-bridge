import { rightsOf } from "carrier-chat/people";
import { clsx } from "clsx";
import type { SessionState, SessionView, Visibility } from "@/lib/chatSessionsApi";

const STATES: Record<SessionState, { label: string; dot: string; text: string }> = {
  idle: { label: "Idle", dot: "bg-slate-500", text: "text-slate-400" },
  working: { label: "Working", dot: "bg-yellow-400 motion-safe:animate-pulse", text: "text-yellow-300" },
  needs_you: { label: "Needs you", dot: "bg-orange-400", text: "text-orange-300" },
  out_of_quota: { label: "Out of quota", dot: "bg-red-400", text: "text-red-300" },
  failed: { label: "Failed", dot: "bg-red-400", text: "text-red-300" },
  closed: { label: "Closed", dot: "bg-slate-600", text: "text-slate-500" },
};

export function SessionStateBadge({ session }: { session: SessionView }) {
  // A state this version does not know is not worth a crash.
  const { state } = session;
  const { label, dot, text } = STATES[state] ?? { ...STATES.idle, label: String(state) };
  // Who may not answer is not the one it waits for.
  const isOthers = state === "needs_you" && !rightsOf(session).act;
  return (
    <span className={clsx("inline-flex shrink-0 items-center gap-1 text-[11px] font-medium", text)}>
      <span aria-hidden className={clsx("h-2 w-2 rounded-full", dot)} />{isOthers ? "Needs an answer" : label}
    </span>
  );
}

/** It has no title before its first message. */
export const chatTitle = ({ title }: SessionView) => title || "New chat";

const SHARED: Record<Visibility, string | null> = { private: null, team: "Team", public: "Public" };

/** Who else can see it; nothing for a private one. */
export function SharedWith({ session: { visibility = "private" } }: { session: SessionView }) {
  const label = SHARED[visibility];
  return label && <span className="shrink-0 rounded-sm bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">{label}</span>;
}

/** How many jobs are done. The plan has an item for each work as well, which is no more than its jobs. */
export function jobsDone({ plan_summary: { done, total }, work = [] }: SessionView): { done: number; total: number } {
  const finished = work.filter(({ status }) => status === "completed").length;
  return { done: Math.max(0, done - finished), total: total - work.length };
}

/** What the session needs from the person, or null. */
export function neededFrom(session: SessionView): string | null {
  if (!rightsOf(session).act) return null;
  const { state, open_entries, plan_summary: { current } } = session;
  switch (state) {
    case "needs_you": {
      const what = open_entries.length > 1 ? `${open_entries.length} answers` : "An answer";
      return `${what} from you${current?.status === "needs_human" ? `: ${current.title}` : ""}`;
    }
    // Both wait until the person writes again.
    case "out_of_quota": return "A message from you, once there is quota again";
    case "failed": return "A message from you to go on";
    default: return null;
  }
}

import { clsx } from "clsx";
import type { AgentState, AgentStatus } from "@/lib/availability";

const DOT: Record<AgentState, string> = {
  available: "bg-emerald-400",
  unchecked: "bg-sky-400",
  busy: "bg-violet-400",
  out_of_quota: "bg-amber-400",
  signed_out: "bg-amber-400",
  offline: "bg-slate-600",
  gone: "bg-red-500",
};

const TEXT: Record<AgentState, string> = {
  available: "text-emerald-400",
  unchecked: "text-sky-300",
  busy: "text-violet-300",
  out_of_quota: "text-amber-300",
  signed_out: "text-amber-300",
  offline: "text-slate-500",
  gone: "text-red-400",
};

export function StatusDot({ status, testId }: { status: AgentStatus; testId?: string }) {
  return (
    <span data-testid={testId} role="img" title={status.hint ?? status.text} aria-label={status.text}
      className={clsx("w-2 h-2 rounded-full shrink-0", DOT[status.state])} />
  );
}

export function StatusText({ status, title }: { status: AgentStatus; title?: string }) {
  return <span title={title ?? status.hint} className={TEXT[status.state]}>{status.text}</span>;
}

/** Whether an agent can start now, and how to sign it in. */
export function AgentStatusLine({ status, title }: {
  status: AgentStatus;
  /** What the provider said about the limit. */
  title?: string;
}) {
  return (
    <div className="text-[10px] text-slate-500">
      <p><StatusText status={status} title={title} /></p>
      {status.state === "signed_out" && status.hint && <p>{status.hint}</p>}
    </div>
  );
}

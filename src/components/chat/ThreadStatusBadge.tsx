"use client";

import { clsx } from "clsx";
import type { ThreadStatus } from "@/lib/chatApi";

const STATUS: Record<ThreadStatus, { label: string; hint: string; dot: string; text: string }> = {
  finished: { label: "Finished", hint: "The agent finished its answer", dot: "bg-emerald-400", text: "text-emerald-300" },
  working: { label: "Working", hint: "The agent is working", dot: "bg-yellow-400 motion-safe:animate-pulse", text: "text-yellow-300" },
  waiting_for_input: { label: "Waiting for you", hint: "The agent asked something and waits for your answer", dot: "bg-slate-400", text: "text-slate-300" },
  not_started: { label: "Not started", hint: "Nothing was asked yet", dot: "bg-slate-500", text: "text-slate-400" },
  failed: { label: "Failed", hint: "The last answer ended early", dot: "bg-red-400", text: "text-red-300" },
};

export function ThreadStatusBadge({ status, error }: { status: ThreadStatus; error?: string | null }) {
  // A status this version does not know is not worth a crash.
  const { label, hint, dot, text } = STATUS[status] ?? { ...STATUS.not_started, label: String(status), hint: "" };
  return (
    <span title={error ? `${hint}: ${error}` : hint} className={clsx("inline-flex items-center gap-1 text-[10px] font-medium", text)}>
      <span aria-hidden className={clsx("w-2 h-2 rounded-full shrink-0", dot)} />{label}
    </span>
  );
}

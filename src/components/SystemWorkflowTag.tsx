"use client";

/** The text half of a system workflow's marking (the tint is the other). */
export function SystemWorkflowTag({ label }: { label: string }) {
  return (
    <span title={`Default workflow of the ${label} integration`}
      className="shrink-0 px-1 rounded-sm border border-indigo-700/70 bg-indigo-950/60 text-[9px] font-semibold uppercase tracking-wide text-indigo-200">
      {label}
    </span>
  );
}

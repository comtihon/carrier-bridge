"use client";

import { clsx } from "clsx";
import { changeVerdict, editDiff, proposedChange } from "@/lib/stepChange";

function DiffText({ text }: { text: string }) {
  return (
    <pre className="text-[11px] font-mono text-slate-300 bg-slate-950/60 border border-slate-800 rounded-sm px-2 py-1 max-h-64 overflow-auto">
      {text.split("\n").map((line, i) => (
        <span key={i} className={clsx("block min-h-[1em]", line.startsWith("+") && "text-emerald-300", line.startsWith("-") && "text-red-300")}>{line}</span>
      ))}
    </pre>
  );
}

const boxCls = "rounded-lg border border-slate-700 bg-slate-800/40 px-3 py-2 mb-2 space-y-1.5 text-xs text-slate-300";

/**
 * A change an agent proposed, or what carrier decided about one, above the
 * step's raw result. Agents wrote parts of it, so it is only ever text.
 */
export function StepChange({ value }: { value: unknown }) {
  const verdict = changeVerdict(value);
  if (verdict) {
    const good = verdict.status === "allowed" || verdict.status === "committed";
    return (
      <div className={boxCls} data-testid="change-verdict">
        <p>Change: <span className={clsx("font-semibold", good ? "text-emerald-300" : "text-amber-300")}>{verdict.status}</span></p>
        {verdict.reason && <p className="whitespace-pre-wrap wrap-break-word">{verdict.reason}</p>}
        {verdict.diff && <DiffText text={verdict.diff} />}
      </div>
    );
  }
  const change = proposedChange(value);
  if (!change) return null;
  return (
    <div className={boxCls} data-testid="proposed-change">
      <p className="font-semibold">Proposed change</p>
      {change.reason && <p className="whitespace-pre-wrap wrap-break-word">{change.reason}</p>}
      {change.edits.map((edit, i) => (
        <div key={i} className="space-y-0.5">
          <p className="font-mono text-[11px] break-all">{edit.path}{edit.all ? " (every occurrence)" : ""}</p>
          <DiffText text={editDiff(edit)} />
        </div>
      ))}
    </div>
  );
}

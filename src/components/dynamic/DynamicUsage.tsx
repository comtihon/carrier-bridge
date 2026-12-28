"use client";

import React from "react";
import { clsx } from "clsx";
import { blockedByRepositoryText, dynamicStepUsage, tokensText, unknownUsageText } from "@/lib/dynamicUsage";
import type { WorkflowRun } from "@/lib/types";

const CHIP = "pointer-events-auto text-[11px] px-2 py-0.5 rounded-lg border bg-slate-900/90 wrap-break-word min-w-0";
const WARN = "border-amber-700/60 text-amber-200";

/** Tokens a dynamic step used against its budget, and what blocked it; nothing when its result has none of it. */
export function DynamicUsage({ run, stepId }: { run: WorkflowRun; stepId: string }) {
  const usage = dynamicStepUsage(run, stepId);
  if (!usage) return null;
  const tokens = tokensText(usage);
  const unknown = unknownUsageText(usage.usage_unknown_jobs);
  const blocked = blockedByRepositoryText(usage.blocked_by_repository);
  if (!tokens && !usage.budget_exceeded && !unknown && !blocked) return null;
  return (
    <div className="flex flex-wrap gap-2" data-testid="dynamic-usage">
      {tokens && <span className={clsx(CHIP, "border-slate-700 text-slate-300")}>{tokens}</span>}
      {usage.budget_exceeded && <span className={clsx(CHIP, "border-red-800 text-red-300")}>Token budget exceeded</span>}
      {unknown && <span className={clsx(CHIP, WARN)}>{unknown}</span>}
      {blocked && <span className={clsx(CHIP, WARN)}>{blocked}</span>}
    </div>
  );
}

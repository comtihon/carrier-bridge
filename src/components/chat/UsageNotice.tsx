"use client";

import { AlertTriangle, Ban } from "lucide-react";
import { clsx } from "clsx";
import { useChatUsage } from "@/hooks/useChatThreads";
import type { UsageStanding } from "@/lib/chatApi";
import { hasCap, standingParts } from "@/lib/chatUsage";
import { formatClock } from "@/lib/runners";

const whose = (s: UsageStanding) => (s.scope === "team" ? "Your team's" : "Your");
const every = (s: UsageStanding) => (s.period === "day" ? "daily" : "monthly");

/** Over the input: a cap that is nearly used up, or one that blocks new messages. */
export function UsageNotice() {
  const tight = useChatUsage()?.usage.filter((s) => s.state !== "ok") ?? [];
  if (tight.length === 0) return null;
  return (
    <div className="space-y-1.5">
      {tight.map((s) => {
        const blocked = s.state === "blocked";
        const Icon = blocked ? Ban : AlertTriangle;
        return (
          <p key={`${s.scope}-${s.id}-${s.period}`} role={blocked ? "alert" : "status"} className={clsx(
            "flex items-start gap-2 rounded-lg border px-3 py-2 text-xs",
            blocked ? "border-red-800 bg-red-950/40 text-red-200" : "border-amber-800 bg-amber-950/30 text-amber-200",
          )}>
            <Icon aria-hidden className="w-3.5 h-3.5 mt-0.5 shrink-0" />
            <span>
              {blocked
                ? `${whose(s)} ${every(s)} chat limit is used up (${standingParts(s).join(", ")}). New messages are possible from ${formatClock(s.resets_at)}.`
                : `${whose(s)} ${every(s)} chat limit is ${Math.floor(s.part * 100)}% used (${standingParts(s).join(", ")}). It resets ${formatClock(s.resets_at)}.`}
            </span>
          </p>
        );
      })}
    </div>
  );
}

/** Every cap that applies to the caller, with a bar. */
export function UsageOverview() {
  const capped = useChatUsage()?.usage.filter((s) => hasCap(s.caps)) ?? [];
  if (capped.length === 0) return null;
  return (
    <ul aria-label="Chat limits" className="w-full max-w-sm space-y-3 text-left">
      {capped.map((s) => (
        <li key={`${s.scope}-${s.id}-${s.period}`} className="space-y-1">
          <p className="flex justify-between text-[11px] text-slate-400">
            <span>{whose(s)} {every(s)} limit</span><span>{Math.floor(s.part * 100)}% used</span>
          </p>
          <div aria-hidden className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
            <div className={clsx("h-full", s.state === "blocked" ? "bg-red-500" : s.state === "warning" ? "bg-amber-400" : "bg-emerald-500")}
              style={{ width: `${Math.min(100, s.part * 100)}%` }} />
          </div>
          <p className="text-[11px] text-slate-500">{standingParts(s).join(", ")}; resets {formatClock(s.resets_at)}</p>
        </li>
      ))}
    </ul>
  );
}

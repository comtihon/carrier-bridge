"use client";

import { Hourglass, Loader2, ShieldAlert, ShieldCheck } from "lucide-react";
import { useWaitingApprovals } from "@/hooks/useWaitingApprovals";
import type { WaitingApproval } from "@/lib/listsApi";
import { RelativeTime } from "../RelativeTime";
import { useShellNav } from "../shell/nav";

/** The main screen of Approvals: what waits for the user, longest first. Answered in the item itself. */
export function ApprovalsScreen() {
  const nav = useShellNav();
  const { waiting, isLoading, allowed } = useWaitingApprovals();
  if (!allowed) return null;
  const open = (entry: WaitingApproval) =>
    nav.openItem(entry.kind === "case" ? { kind: "approval", item: entry.item } : { kind: "run", id: entry.runId });
  const items = waiting?.items ?? [];

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <header className="shrink-0 border-b border-slate-800 px-6 py-4">
        <h2 className="text-sm font-semibold text-white">Waiting for you</h2>
        <p className="text-[11px] text-slate-500">What only goes on when somebody decides, the longest wait first.</p>
      </header>
      <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4">
        {waiting?.error && <p role="alert" className="mb-3 text-xs text-red-400">{waiting.error}</p>}
        {isLoading && !waiting && (
          <p className="flex items-center justify-center gap-2 py-10 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" />Loading…
          </p>
        )}
        {waiting && !waiting.error && items.length === 0 && (
          <div className="flex flex-col items-center gap-2 py-16 text-center">
            <ShieldCheck className="w-8 h-8 text-emerald-500" aria-hidden />
            <p className="text-sm font-semibold text-slate-200">Nothing waits for you</p>
            <p className="max-w-sm text-xs text-slate-500">Held data changes and runs at an approval step appear here as soon as you can answer them.</p>
          </div>
        )}
        {items.length > 0 && (
          <ul aria-label="Waiting for you" className="max-w-4xl space-y-2">
            {items.map((entry) => {
              const Icon = entry.kind === "case" ? ShieldAlert : Hourglass;
              return (
                <li key={entry.key}>
                  <button type="button" onClick={() => open(entry)}
                    className="flex w-full items-start gap-3 rounded-xl border border-amber-800/70 bg-amber-950/10 px-4 py-3 text-left transition-colors hover:border-amber-700">
                    <Icon className="mt-0.5 w-4 h-4 shrink-0 text-amber-400" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-semibold text-slate-200">
                        {entry.workflow}{entry.step && <span className="font-normal text-slate-500"> · {entry.step}</span>}
                      </span>
                      <span className="mt-0.5 line-clamp-2 text-xs text-slate-400">{entry.ask}</span>
                    </span>
                    <span className="shrink-0 text-right text-[11px] text-slate-500">
                      <span className="block text-amber-300">{entry.kind === "case" ? "Data change" : "Run"}</span>
                      asked <RelativeTime iso={entry.since} />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {!!waiting?.more && <p className="mt-3 text-xs text-slate-500">{waiting.more} more are not listed here.</p>}
      </div>
    </div>
  );
}

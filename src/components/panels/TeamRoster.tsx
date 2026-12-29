"use client";

import { Loader2, Users } from "lucide-react";
import { useVisibleTeams } from "@/hooks/useTeamPage";

/** The caller's team as its ordinary members see it: names and roles. */
export function TeamRoster({ mySub }: { mySub: string | null }) {
  const { teams, error } = useVisibleTeams();
  return (
    <div className="flex-1 overflow-y-auto p-2 space-y-2">
      {error && <p role="alert" className="text-[10px] text-red-400 bg-red-950/30 border border-red-800 rounded-sm px-2 py-1">{error}</p>}
      {!teams && !error && <Loader2 aria-label="Loading" className="w-3 h-3 mx-auto text-slate-600 animate-spin" />}
      {teams?.map((team) => (
        <section key={team.id} aria-label={team.name} className="rounded-xl border border-slate-800 bg-slate-900/40 px-3 py-2.5 space-y-2">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
            <Users className="w-4 h-4 shrink-0 text-emerald-400" /><span className="truncate">{team.name}</span>
          </h3>
          <ul className="space-y-1">
            {team.members.map((m) => (
              <li key={m.sub} className="flex items-center gap-1.5 text-[11px] text-slate-300">
                <span className="truncate flex-1" title={m.email ?? undefined}>
                  {m.name || m.email || m.sub}{m.sub === mySub && <span className="text-slate-500"> (you)</span>}
                </span>
                {m.role === "admin" && (
                  <span className="shrink-0 px-1 rounded-sm border border-emerald-700/70 text-emerald-300 text-[9px] uppercase tracking-wide">admin</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

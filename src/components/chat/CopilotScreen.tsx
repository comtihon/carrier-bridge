"use client";

import { BotMessageSquare, Loader2, Plus } from "lucide-react";
import { useChatThreads } from "@/hooks/useChatThreads";
import { useShellNav } from "../shell/nav";
import { UsageOverview } from "./UsageNotice";
import { useNewThread } from "./useNewThread";

/** The main area while the Copilot panel is open and no thread is. */
export function CopilotScreen() {
  const nav = useShellNav();
  const { supported } = useChatThreads();
  const { start, busy, error } = useNewThread((id) => nav.openItem({ kind: "chat", id }));
  return (
    <div className="flex-1 overflow-y-auto flex flex-col items-center justify-center gap-4 px-8 text-center">
      <BotMessageSquare className="w-8 h-8 text-sky-400" />
      <div className="space-y-1">
        <h2 className="text-sm font-semibold text-slate-200">Copilot</h2>
        <p className="text-xs text-slate-500 max-w-sm leading-relaxed">
          {supported
            ? "Pick a thread to go on with it, or start a new one: ask about a run, start a workflow, or have one built or changed."
            : "Ask Copilot to start a workflow or to check on one. Runs it starts open here."}
        </p>
      </div>
      {supported && (
        <>
          <button type="button" onClick={start} disabled={busy}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-800/60 hover:bg-slate-800 text-xs font-semibold text-slate-200 disabled:opacity-50 transition-colors">
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}New thread
          </button>
          {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
          <UsageOverview />
        </>
      )}
    </div>
  );
}

"use client";

import { useState } from "react";
import { agentReply } from "@/lib/api";
import type { WorkflowRun } from "@/lib/types";

/** The question an agent of the run asks, with a place to answer it. */
export function AgentQuestionCard({ run, onUpdate }: { run: WorkflowRun; onUpdate: (r: WorkflowRun) => void }) {
  const q = run.pending_question;
  const [answer, setAnswer] = useState("");
  const [loading, setLoading] = useState(false);
  if (!q) return null;

  async function submit(value: string) {
    setLoading(true);
    try {
      await agentReply(run.id, value);
      onUpdate({ ...run, pending_question: null });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="rounded-lg border border-sky-700/60 bg-sky-950/30 px-4 py-4 space-y-3">
      <h3 className="text-sm font-semibold text-sky-300 flex items-center gap-2">
        <span className="w-2 h-2 rounded-full bg-sky-400 animate-pulse" />
        Agent needs clarification
      </h3>
      <p className="text-xs text-slate-300">{q.question}</p>
      {q.options && q.options.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {q.options.map((opt) => (
            <button key={opt} onClick={() => submit(opt)} disabled={loading}
              className="px-3 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-600 text-white text-xs font-medium transition-colors disabled:opacity-50">
              {opt}
            </button>
          ))}
        </div>
      ) : (
        <div className="flex gap-2">
          <input type="text" value={answer} onChange={(e) => setAnswer(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && answer.trim() && submit(answer.trim())}
            placeholder="Type your answer…"
            className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 focus:outline-hidden focus:border-sky-500" />
          <button onClick={() => submit(answer.trim())} disabled={loading || !answer.trim()}
            className="px-3 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-600 text-white text-xs font-medium disabled:opacity-50">
            Send
          </button>
        </div>
      )}
    </div>
  );
}

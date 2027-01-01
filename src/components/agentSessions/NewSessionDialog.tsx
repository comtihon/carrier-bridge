"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { clsx } from "clsx";
import { newOpId } from "carrier-chat/client";
import { useAgentSessions, useSessionAgents, useStoreSession } from "@/hooks/useAgentSessions";
import { createAgentSession, type AgentOffer } from "@/lib/agentSessionsApi";
import { ApiError, isApiStatus } from "@/lib/api";
import { dsFieldCls } from "../fieldStyles";
import { ModalShell } from "../IntegrationWorkflows";

const labelCls = "block text-xs font-medium text-slate-300";

export default function NewSessionDialog({ onCreated, onClose }: {
  onCreated: (id: string) => void;
  onClose: () => void;
}) {
  const id = useId();
  const { agents, error: agentsError } = useSessionAgents();
  const { reload } = useAgentSessions();
  const storeSession = useStoreSession();
  const [title, setTitle] = useState("");
  const [goal, setGoal] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [model, setModel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One for this form, whatever is sent again: the request whose answer was
  // lost may have made the session already.
  const [opId, setOpId] = useState(newOpId);
  const unanswered = useRef(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const isOpen = useRef(false);
  useEffect(() => {
    isOpen.current = true;
    titleRef.current?.focus();
    return () => { isOpen.current = false; };
  }, []);

  const agent = agents?.find((a) => a.can_start && (picked === null || a.id === picked));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!agent || busy) return;
    setBusy(true);
    setError(null);
    try {
      const session = await createAgentSession({
        op_id: opId,
        title: title.trim(),
        ...(goal.trim() && { goal: goal.trim() }),
        agent: { id: agent.id, ...(model && { model }) },
      });
      storeSession(session);
      if (isOpen.current) onCreated(session.id);
    } catch (err) {
      if (isApiStatus(err, 409) && unanswered.current) {
        // The form was changed after a request that did arrive.
        setError("An earlier try has already begun a session. Look for it in the list; sending this again begins another one.");
        setOpId(newOpId());
        unanswered.current = false;
        void reload();
      } else {
        if (!(err instanceof ApiError) || err.status >= 500) unanswered.current = true;
        setError(err instanceof Error ? err.message : "The session could not be started");
      }
      setBusy(false);
    }
  }

  return (
    <ModalShell title="New agent session" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)} className="-m-1 max-h-[70dvh] space-y-4 overflow-y-auto p-1">
        <div className="space-y-1">
          <label htmlFor={`${id}-title`} className={labelCls}>Title</label>
          <input ref={titleRef} id={`${id}-title`} required maxLength={200} value={title}
            onChange={(e) => setTitle(e.target.value)} className={dsFieldCls} />
        </div>
        <fieldset className="space-y-1">
          <legend className={labelCls}>Agent</legend>
          {agentsError && <p role="alert" className="text-xs text-red-400">Could not load the agents: {agentsError}</p>}
          {!agents && !agentsError && <p role="status" className="text-xs text-slate-500">Loading agents…</p>}
          {agents?.length === 0 && (
            <p className="text-xs text-slate-500">No agent can be used for this. It takes one that runs on a connected machine.</p>
          )}
          <div className="max-h-48 space-y-1 overflow-y-auto">
            {agents?.map((offer) => (
              <AgentOption key={offer.id} offer={offer} name={`${id}-agent`} checked={offer === agent}
                onPick={() => { setPicked(offer.id); setModel(""); }} />
            ))}
          </div>
        </fieldset>
        {agent && agent.models.length > 0 && (
          <div className="space-y-1">
            <label htmlFor={`${id}-model`} className={labelCls}>Model</label>
            <select id={`${id}-model`} value={model} onChange={(e) => setModel(e.target.value)} className={dsFieldCls}>
              <option value="">The agent&apos;s own</option>
              {agent.models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
        )}
        <div className="space-y-1">
          <label htmlFor={`${id}-goal`} className={labelCls}>Goal (optional)</label>
          <textarea id={`${id}-goal`} rows={2} maxLength={2000} value={goal}
            onChange={(e) => setGoal(e.target.value)} className={dsFieldCls} />
        </div>
        {error && <p role="alert" className="text-xs whitespace-pre-wrap text-red-400">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose}
            className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-slate-300 transition-colors hover:bg-slate-700">Cancel</button>
          <button type="submit" disabled={busy || !agent || !title.trim()}
            className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-sky-500 disabled:opacity-50">
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}Start session
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

function AgentOption({ offer, name, checked, onPick }: { offer: AgentOffer; name: string; checked: boolean; onPick: () => void }) {
  return (
    <label className={clsx(
      "flex items-start gap-2 rounded-lg border px-3 py-2 text-sm",
      checked ? "border-sky-600 bg-sky-950/40" : "border-slate-700",
      offer.can_start ? "cursor-pointer text-slate-200" : "text-slate-500",
    )}>
      <input type="radio" name={name} checked={checked} disabled={!offer.can_start} onChange={onPick} className="mt-1" />
      <span className="min-w-0 wrap-break-word">
        {offer.name}
        {!offer.can_start && <span className="block text-xs">{offer.reason ?? "It cannot start now"}</span>}
      </span>
    </label>
  );
}

"use client";

import { lazy, useEffect, useRef, useState } from "react";
import { ArrowLeft, Pencil, Square } from "lucide-react";
import { useStoreSession, type SessionsAvailability } from "@/hooks/useAgentSessions";
import { closeAgentSession, renameAgentSession, type SessionView } from "@/lib/agentSessionsApi";
import { ConfirmDialog } from "../chat/ConfirmDialog";
import { RenameForm } from "../chat/ThreadList";
import { ModalShell } from "../IntegrationWorkflows";
import { LazyPart } from "./LazyPart";

const SessionChat = lazy(() => import("./SessionChat"));

const actionCls = "flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs text-slate-400 hover:bg-slate-800 hover:text-white transition-colors";

/** One agent session in the main area. `availability`: whether the caller has sessions at all. */
export function SessionScreen({ sessionId, availability: { available, error, retry }, onBack }: {
  sessionId: string;
  availability: SessionsAvailability;
  onBack: () => void;
}) {
  const [session, setSession] = useState<SessionView | null>(null);
  const [asking, setAsking] = useState<"rename" | "close" | null>(null);
  const storeSession = useStoreSession();
  const screenRef = useRef<HTMLElement>(null);
  useEffect(() => { screenRef.current?.focus(); }, []);
  const isClosed = session?.state === "closed";
  useEffect(() => {
    // The button that closed it is gone, and the focus with it.
    if (isClosed && document.activeElement === document.body) screenRef.current?.focus();
  }, [isClosed]);

  function take(changed: SessionView) {
    setSession(changed);
    storeSession(changed);
  }

  return (
    <section ref={screenRef} tabIndex={-1} aria-label="Agent session" className="flex min-h-0 flex-1 flex-col focus:outline-hidden">
      <div className="flex shrink-0 items-center gap-1 border-b border-slate-800 bg-slate-900/60 px-2 py-1">
        <button type="button" onClick={onBack} className={actionCls}>
          <ArrowLeft className="h-3.5 w-3.5" />All sessions
        </button>
        <span className="flex-1" />
        {session && (
          <button type="button" onClick={() => setAsking("rename")} className={actionCls}>
            <Pencil className="h-3.5 w-3.5" />Rename
          </button>
        )}
        {session && !isClosed && (
          <button type="button" onClick={() => setAsking("close")} className={actionCls}>
            <Square className="h-3.5 w-3.5" />Close session
          </button>
        )}
      </div>
      <div className="min-h-0 flex-1">
        {error !== null ? (
          <p role="alert" className="p-4 text-center text-sm wrap-break-word text-red-400">
            Could not load agent sessions: {error}{" "}
            <button type="button" onClick={retry} className="text-sky-400 hover:underline">Try again</button>
          </p>
        ) : available === false ? (
          <p role="alert" className="p-4 text-center text-sm text-slate-300">This session does not exist.</p>
        ) : available && (
          <LazyPart><SessionChat sessionId={sessionId} onSessionChanged={take} /></LazyPart>
        )}
      </div>
      {session && asking === "rename" && (
        <ModalShell title="Rename session" onClose={() => setAsking(null)}>
          <RenameForm label="Session title" title={session.title} onCancel={() => setAsking(null)}
            onSave={async (title) => {
              take(await renameAgentSession(sessionId, title));
              setAsking(null);
            }} />
        </ModalShell>
      )}
      {session && asking === "close" && (
        <ConfirmDialog title="Close this session?" confirm="Close session" onClose={() => setAsking(null)}
          onConfirm={async () => {
            // The chat reports the new state.
            await closeAgentSession(sessionId);
            setAsking(null);
          }}>
          The agent ends, and no more messages can be sent to &quot;{session.title}&quot;. What was written stays readable.
        </ConfirmDialog>
      )}
    </section>
  );
}

"use client";

import { lazy, useEffect, useRef, useState } from "react";
import { clsx } from "clsx";
import { Plus } from "lucide-react";
import { useAgentSessions } from "@/hooks/useAgentSessions";
import type { SessionView } from "@/lib/agentSessionsApi";
import { formatAgo } from "@/lib/runners";
import { itemHash } from "@/lib/itemAddress";
import { PanelShell } from "../panels/dock";
import { LazyPart } from "./LazyPart";
import { neededFrom, SessionStateBadge } from "./SessionState";

const NewSessionDialog = lazy(() => import("./NewSessionDialog"));

/** The caller's agent sessions, in the backend's order: those that need them first. */
export function SessionsPanel({ selectedId, onOpen, onClose }: {
  selectedId: string | null;
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  const { sessions, error, reload } = useAgentSessions();
  const [creating, setCreating] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);

  // Back from a session, the focus goes to its row: the button that led here is gone.
  const left = useRef(selectedId);
  useEffect(() => {
    const before = left.current;
    left.current = selectedId;
    if (!before || selectedId || document.activeElement !== document.body) return;
    const rows = [...listRef.current?.querySelectorAll("a") ?? []];
    (rows.find((row) => row.hash === itemHash({ kind: "session", id: before })) ?? rows[0])?.focus();
  }, [selectedId]);

  return (
    <PanelShell id="sessions" onClose={onClose}
      actions={
        <button type="button" onClick={() => setCreating(true)} aria-label="New session"
          className="flex items-center gap-1 rounded-lg bg-sky-600 px-2 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-sky-500">
          <Plus className="h-3 w-3" />New
        </button>
      }>
      <div className="flex-1 overflow-y-auto p-2">
        {error && (
          <p role="alert" className="py-6 text-center text-xs wrap-break-word text-red-400">
            Could not load your sessions: {error}{" "}
            <button type="button" onClick={() => void reload()} className="text-sky-400 hover:underline">Try again</button>
          </p>
        )}
        {!sessions && !error && <p role="status" className="py-6 text-center text-xs text-slate-500">Loading sessions…</p>}
        {sessions?.length === 0 && (
          <p className="py-6 text-center text-xs text-slate-500">
            No sessions yet. In a session an agent works for you on a connected machine, for as long as it takes.
          </p>
        )}
        {sessions && sessions.length > 0 && (
          <ul ref={listRef} aria-label="Agent sessions" className="mx-auto max-w-4xl space-y-1">
            {sessions.map((session) => (
              <li key={session.id}>
                <SessionRow session={session} isOpen={session.id === selectedId} onOpen={() => onOpen(session.id)} />
              </li>
            ))}
          </ul>
        )}
      </div>
      {creating && (
        <LazyPart>
          <NewSessionDialog onClose={() => setCreating(false)}
            onCreated={(id) => { setCreating(false); onOpen(id); }} />
        </LazyPart>
      )}
    </PanelShell>
  );
}

function SessionRow({ session, isOpen, onOpen }: { session: SessionView; isOpen: boolean; onOpen: () => void }) {
  const { title, goal, state, updated_at, plan_summary: { current, done, total } } = session;
  const needed = neededFrom(session);
  return (
    <a href={itemHash({ kind: "session", id: session.id })} aria-current={isOpen ? "page" : undefined}
      onClick={(e) => {
        // A new tab or window is the browser's.
        if (e.ctrlKey || e.metaKey || e.shiftKey) return;
        e.preventDefault();
        onOpen();
      }}
      className={clsx(
        "block space-y-1 rounded-lg border px-3 py-2 transition-colors",
        isOpen ? "border-sky-700 bg-sky-950/40" : "border-slate-800 hover:bg-slate-800/60",
      )}>
      <span className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="min-w-0 truncate text-sm text-slate-200" title={title}>{title}</span>
        <SessionStateBadge state={state} />
      </span>
      {goal && <span className="block truncate text-xs text-slate-500" title={goal}>{goal}</span>}
      {needed ? (
        <span className="block text-xs font-medium text-orange-300">Needed: {needed}</span>
      ) : current && <span className="block truncate text-xs text-slate-400">Now: {current.title}</span>}
      <span className="flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500 *:whitespace-nowrap">
        {total > 0 && (
          <>
            <span aria-hidden className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-700">
              <span className="block h-full bg-emerald-400" style={{ width: `${(100 * done) / total}%` }} />
            </span>
            <span>{done} of {total} done</span>
          </>
        )}
        <span>{formatAgo(updated_at)}</span>
      </span>
    </a>
  );
}

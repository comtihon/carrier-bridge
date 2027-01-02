"use client";

import { namesFor } from "carrier-chat/people";
import { useEffect, useMemo, useRef, useState } from "react";
import { clsx } from "clsx";
import { FilePen, Plus } from "lucide-react";
import { useChats, useEarlierChats } from "@/hooks/useChatSessions";
import { useWorkflowDrafts } from "@/hooks/useDrafts";
import type { SessionView } from "@/lib/chatSessionsApi";
import { formatAgo } from "@/lib/runners";
import { itemHash } from "@/lib/itemAddress";
import { PanelShell } from "../panels/dock";
import { earlierTitle } from "./EarlierChatScreen";
import { chatTitle, jobsDone, neededFrom, SessionStateBadge, SharedWith } from "./SessionState";

const SCOPES = { all: "All", mine: "Mine", shared: "From others" };
type Scope = keyof typeof SCOPES;

/** The chats the caller can see, in the backend's order: those that need them first. */
export function ChatsPanel({ me, selectedId, earlierId, onOpen, onNew, onOpenEarlier, onOpenDraft, onClose }: {
  /** The id of the caller. */
  me: string | null;
  selectedId: string | null;
  /** The open one of the earlier chats. */
  earlierId: string | null;
  onOpen: (id: string) => void;
  onNew: () => void;
  onOpenEarlier: (threadId: string) => void;
  onOpenDraft: (workflowId: string) => void;
  onClose: () => void;
}) {
  const { sessions, error, reload } = useChats();
  const earlier = useEarlierChats();
  const drafts = useWorkflowDrafts();
  const isDraft = (id: string) => drafts.some((d) => d.workflow_id === id);
  const drafted = new Set(sessions?.flatMap((s) => s.drafts ?? []));
  // Those no chat above leads to.
  const otherDrafts = sessions ? drafts.filter((d) => !drafted.has(d.workflow_id)) : [];
  const ownerOf = ({ owner }: SessionView) => (me !== null && owner && owner.id !== me ? owner : null);
  const hasShared = !!sessions?.some(ownerOf);
  const [picked, setPicked] = useState<Scope>("all");
  const scope = hasShared ? picked : "all";
  const shown = sessions?.filter((s) => scope === "all" || (ownerOf(s) !== null) === (scope === "shared")) ?? [];
  const nameOf = useMemo(() => namesFor(sessions?.flatMap((s) => s.owner ?? []) ?? []), [sessions]);
  const fromOf = (session: SessionView) => {
    const owner = ownerOf(session);
    return owner && nameOf(owner);
  };
  const listRef = useRef<HTMLUListElement>(null);

  // Back from a chat, the focus goes to its row: the button that led here is gone.
  const left = useRef(selectedId);
  useEffect(() => {
    const before = left.current;
    left.current = selectedId;
    if (!before || selectedId || document.activeElement !== document.body) return;
    const rows = [...listRef.current?.querySelectorAll("a") ?? []];
    (rows.find((row) => row.hash === itemHash({ kind: "session", id: before })) ?? rows[0])?.focus();
  }, [selectedId]);

  return (
    <PanelShell id="chat" onClose={onClose}
      actions={
        <button type="button" onClick={onNew} aria-label="New chat"
          className="flex items-center gap-1 rounded-lg bg-sky-600 px-2 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-sky-500">
          <Plus className="h-3 w-3" />New
        </button>
      }>
      <div className="flex-1 space-y-4 overflow-y-auto p-2">
        {error && (
          <p role="alert" className="py-6 text-center text-xs wrap-break-word text-red-400">
            Could not load your chats: {error}{" "}
            <button type="button" onClick={() => void reload()} className="text-sky-400 hover:underline">Try again</button>
          </p>
        )}
        {!sessions && !error && <p role="status" className="py-6 text-center text-xs text-slate-500">Loading chats…</p>}
        {sessions?.length === 0 && (
          <p className="py-6 text-center text-xs text-slate-500">
            No chats yet. Begin one with New: ask a question, or say what should be done.
          </p>
        )}
        {hasShared && (
          <div role="group" aria-label="Which chats" className="mx-auto flex max-w-4xl gap-1">
            {(Object.keys(SCOPES) as Scope[]).map((of) => (
              <button key={of} type="button" aria-pressed={of === scope} onClick={() => setPicked(of)}
                className={clsx("rounded-lg px-2 py-1 text-[11px] font-medium transition-colors",
                  of === scope ? "bg-slate-700 text-white" : "text-slate-400 hover:bg-slate-800 hover:text-white")}>
                {SCOPES[of]}
              </button>
            ))}
          </div>
        )}
        {shown.length === 0 && hasShared && <p className="py-6 text-center text-xs text-slate-500">None of your own yet.</p>}
        {shown.length > 0 && (
          <ul ref={listRef} aria-label="Chats" className="mx-auto max-w-4xl space-y-1">
            {shown.map((session) => (
              <li key={session.id}>
                <SessionRow session={session} from={fromOf(session)} isOpen={session.id === selectedId} hasDraft={!!session.drafts?.some(isDraft)} onOpen={() => onOpen(session.id)} />
              </li>
            ))}
          </ul>
        )}
        {otherDrafts.length > 0 && (
          <Others title="Other workflow drafts">
            {otherDrafts.map((draft) => (
              <OtherRow key={draft.workflow_id} isOpen={false} onOpen={() => onOpenDraft(draft.workflow_id)}>
                <FilePen aria-hidden className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                <span className="truncate">{draft.name || draft.workflow_id}</span>
              </OtherRow>
            ))}
          </Others>
        )}
        {(earlier.threads.length > 0 || earlier.error) && (
          <Others title="Earlier chats">
            {earlier.error && <li role="alert" className="px-3 text-xs wrap-break-word text-red-400">Could not load them: {earlier.error}</li>}
            {earlier.threads.map((thread) => (
              <OtherRow key={thread.id} isOpen={thread.id === earlierId} onOpen={() => onOpenEarlier(thread.id)}>
                <span className="min-w-0 flex-1 truncate" title={earlierTitle(thread.title)}>{earlierTitle(thread.title)}</span>
                {thread.updated_at && <span className="shrink-0 text-[11px] text-slate-500">{formatAgo(thread.updated_at)}</span>}
              </OtherRow>
            ))}
          </Others>
        )}
      </div>
    </PanelShell>
  );
}

function Others({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mx-auto max-w-4xl space-y-1">
      <h3 className="px-1 text-[11px] font-semibold text-slate-500">{title}</h3>
      <ul aria-label={title}>{children}</ul>
    </section>
  );
}

function OtherRow({ isOpen, onOpen, children }: { isOpen: boolean; onOpen: () => void; children: React.ReactNode }) {
  return (
    <li>
      <button type="button" onClick={onOpen} aria-current={isOpen || undefined}
        className={clsx(
          "flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-xs text-slate-300 transition-colors",
          isOpen ? "bg-sky-950/40" : "hover:bg-slate-800/60",
        )}>
        {children}
      </button>
    </li>
  );
}

function SessionRow({ session, from, isOpen, hasDraft, onOpen }: {
  session: SessionView;
  /** Its owner, when that is somebody else. */
  from: string | null;
  isOpen: boolean;
  /** It made a workflow draft that is not published. */
  hasDraft: boolean;
  onOpen: () => void;
}) {
  const title = chatTitle(session);
  const { goal, updated_at, plan_summary: { current } } = session;
  const { done, total } = jobsDone(session);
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
        <SessionStateBadge session={session} />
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
        {hasDraft && <span className="font-medium text-amber-300">Draft</span>}
        <SharedWith session={session} />
        {from && <span className="min-w-0 truncate">from <bdi className="text-slate-300">{from}</bdi></span>}
      </span>
    </a>
  );
}

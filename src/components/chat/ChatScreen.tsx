"use client";

import { rightsOf } from "carrier-chat/people";
import { lazy, useEffect, useRef, useState } from "react";
import { FilePen, PanelRightClose, PanelRightOpen, Pencil, Square } from "lucide-react";
import { useSWRConfig } from "swr";
import { CHAT_USAGE_KEY, useForgetSession, useStoreSession, type ChatAvailability } from "@/hooks/useChatSessions";
import { useLiveDrafts, useWorkflowDrafts } from "@/hooks/useDrafts";
import { useNarrow } from "@/hooks/useNarrow";
import { usePersistentBoolean } from "@/hooks/usePersistentBoolean";
import { RUN_COUNTS_KEY } from "@/hooks/useWorkflowRows";
import { endChat, renameChat, type Draft, type SessionView } from "@/lib/chatSessionsApi";
import type { DraftEdit } from "@/lib/draftCanvas";
import { ModalShell } from "../IntegrationWorkflows";
import { useShellNav } from "../shell/nav";
import { ChatGate } from "./ChatGate";
import { ChatToolbar, toolCls } from "./ChatToolbar";
import { ConfirmDialog } from "./ConfirmDialog";
import { DraftPane } from "./DraftPane";
import { RenameForm } from "./RenameForm";
import { chatTitle } from "./SessionState";
import { SplitPane } from "./SplitPane";
import { UsageNotice } from "./UsageNotice";

const OpenChat = lazy(async () => ({ default: (await import("./OpenChat")).OpenChat }));
const CANVAS_KEY = "carrier-bridge.chat.canvas";

/** One chat in the main area, and next to it the workflow it is drafting. */
export function ChatScreen({ sessionId, availability, isNew, onBack, onPublished }: {
  sessionId: string;
  availability: ChatAvailability;
  /** Its first message was just sent: the user goes on writing. */
  isNew: boolean;
  onBack: () => void;
  onPublished: () => void;
}) {
  const [session, setSession] = useState<SessionView | null>(null);
  const [asking, setAsking] = useState<"rename" | "end" | null>(null);
  const storeSession = useStoreSession();
  const forgetSession = useForgetSession();
  const { mutate } = useSWRConfig();
  const stored = useWorkflowDrafts();
  const live = useLiveDrafts();
  const screenRef = useRef<HTMLElement>(null);
  useEffect(() => { if (!isNew) screenRef.current?.focus(); }, [isNew]);
  const isClosed = session?.state === "closed";
  const canManage = session !== null && rightsOf(session).manage;
  useEffect(() => {
    // The button that ended it is gone, and the focus with it.
    if (isClosed && document.activeElement === document.body) screenRef.current?.focus();
  }, [isClosed]);

  function take(changed: SessionView) {
    // The Runs panel counts a run at once.
    if (session && (changed.work?.length ?? 0) > (session.work?.length ?? 0)) {
      void mutate((key) => Array.isArray(key) && key[0] === RUN_COUNTS_KEY);
    }
    setSession(changed);
    storeSession(changed);
  }

  /** Its owner has closed it to the user. */
  function lost() {
    setSession(null);
    setAsking(null);
    forgetSession(sessionId);
  }

  function settled() {
    live.settled();
    void mutate(CHAT_USAGE_KEY);
  }

  function drafted(draft: Draft) {
    live.drafted(draft);
    // The list takes it for this chat's at once.
    if (session && !session.drafts?.includes(draft.workflow_id)) {
      const changed = { ...session, drafts: [...(session.drafts ?? []), draft.workflow_id] };
      setSession(changed);
      storeSession(changed);
    }
  }

  // ── Drafts ────────────────────────────────────────────────────────────────
  const isNarrow = useNarrow();
  const [isWanted, setWanted] = usePersistentBoolean(CANVAS_KEY, true);
  // A phone has room for one of the two, and begins with the chat.
  const [isAlone, setAlone] = useState(false);
  const isCanvasOpen = isNarrow ? isAlone : isWanted;
  const [picked, setPicked] = useState<string | null>(null);
  // Published here: its pane, which says so, stays until there is another draft to show.
  const [published, setPublished] = useState<{ id: string; name: string } | null>(null);
  const drafts = !session ? [] : [...new Set([
    ...[...live.edits.keys()].reverse(),
    ...(session.drafts ?? []).filter((id) => stored.some((d) => d.workflow_id === id)).reverse(),
  ])];
  const shown = picked !== null && drafts.includes(picked) ? picked : drafts[0] ?? published?.id;
  const nameOf = (id: string) => stored.find((d) => d.workflow_id === id)?.name || id;

  const canvas = shown !== undefined && isCanvasOpen ? (
    <Canvas shown={shown} drafts={drafts} nameOf={nameOf} published={published} isBusy={session?.state === "working"}
      edits={live.edits.get(shown)} onPick={setPicked} onDropped={live.drop}
      onPublished={(id) => { setPublished({ id, name: nameOf(id) }); live.drop(id); onPublished(); }} />
  ) : null;

  return (
    <section ref={screenRef} tabIndex={-1} aria-label="Chat" className="flex min-h-0 flex-1 flex-col focus:outline-hidden">
      {availability.available && (
        <ChatToolbar onBack={onBack}>
          {shown !== undefined && (
            <button type="button" onClick={() => (isNarrow ? setAlone : setWanted)(!isCanvasOpen)} className={toolCls}>
              {isCanvasOpen ? <PanelRightClose className="h-3.5 w-3.5" /> : <PanelRightOpen className="h-3.5 w-3.5" />}
              {isCanvasOpen ? "Hide draft" : "Show draft"}
            </button>
          )}
          {canManage && (
            <button type="button" onClick={() => setAsking("rename")} className={toolCls}>
              <Pencil className="h-3.5 w-3.5" />Rename
            </button>
          )}
          {canManage && !isClosed && (
            <button type="button" onClick={() => setAsking("end")} className={toolCls}>
              <Square className="h-3.5 w-3.5" />End chat
            </button>
          )}
        </ChatToolbar>
      )}
      {!isCanvasOpen && drafts.length > 0 && (
        <p className="flex shrink-0 items-center gap-2 border-b border-amber-800/60 bg-amber-950/30 px-4 py-1.5 text-[11px] text-amber-200">
          <FilePen aria-hidden className="h-3.5 w-3.5 shrink-0" />
          <span>
            Not live yet: this chat has {drafts.length === 1 ? `a draft of "${nameOf(drafts[0])}"` : `${drafts.length} workflow drafts`}. Show the draft to publish or discard it.
          </span>
        </p>
      )}
      {session?.assistant && !isClosed && <div className="shrink-0 px-3 not-empty:py-2"><UsageNotice /></div>}
      <ChatGate availability={availability}>
        <SplitPane isRightAlone={isNarrow} right={canvas} left={
          <div className="min-h-0 min-w-0 flex-1">
            <OpenChat sessionId={sessionId} capabilities={availability.capabilities} hasFocus={isNew} onSessionChanged={take} onLost={lost} onDraft={drafted} onSettled={settled} />
          </div>
        } />
      </ChatGate>
      {session && asking === "rename" && (
        <ModalShell title="Rename chat" onClose={() => setAsking(null)}>
          <RenameForm title={chatTitle(session)} onCancel={() => setAsking(null)}
            onSave={async (title) => {
              take(await renameChat(sessionId, title));
              setAsking(null);
            }} />
        </ModalShell>
      )}
      {session && asking === "end" && (
        <ConfirmDialog title="End this chat?" confirm="End chat" onClose={() => setAsking(null)}
          onConfirm={async () => {
            // The chat reports the new state.
            await endChat(sessionId);
            setAsking(null);
          }}>
          No more messages can be sent to &quot;{chatTitle(session)}&quot;{session.agent && ", and its agent ends"}. What was written stays readable.
        </ConfirmDialog>
      )}
    </section>
  );
}

/** The drafts of a chat, one at a time. */
function Canvas({ shown, drafts, nameOf, published, isBusy, edits, onPick, onPublished, onDropped }: {
  shown: string;
  drafts: string[];
  nameOf: (id: string) => string;
  published: { id: string; name: string } | null;
  isBusy: boolean;
  edits: DraftEdit[] | undefined;
  onPick: (id: string) => void;
  onPublished: (id: string) => void;
  onDropped: (id: string) => void;
}) {
  const nav = useShellNav();
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      {published && published.id !== shown && (
        <p role="status" className="shrink-0 border-b border-slate-800 px-3 py-1.5 text-[11px] text-emerald-300">&quot;{published.name}&quot; is published.</p>
      )}
      {drafts.length > 1 && (
        <label className="flex shrink-0 items-center gap-2 border-b border-slate-800 px-3 py-1.5 text-[11px] text-slate-400">
          Draft
          <select value={shown} onChange={(e) => onPick(e.target.value)}
            className="min-w-0 flex-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-xs text-slate-200">
            {drafts.map((id) => <option key={id} value={id}>{nameOf(id)}</option>)}
          </select>
        </label>
      )}
      <DraftPane key={shown} workflowId={shown} busy={isBusy} edits={edits}
        onOpenWorkflow={(id) => nav.openItem({ kind: "workflow", id })} onPublished={onPublished} onDiscarded={onDropped} />
    </div>
  );
}

"use client";

import { useState } from "react";
import { FilePen, Loader2, PanelRightClose, PanelRightOpen } from "lucide-react";
import { useChatThreads, useWorkflowDrafts } from "@/hooks/useChatThreads";
import { usePersistentBoolean } from "@/hooks/usePersistentBoolean";
import type { ChatThread } from "@/lib/chatApi";
import { useShellNav } from "../shell/nav";
import { useLiveThreads, useThreadSessionField } from "./chatContext";
import { DraftPane } from "./DraftPane";
import { SplitPane } from "./SplitPane";
import { ThreadView } from "./ThreadView";

const CANVAS_KEY = "carrier-bridge.chat.canvas";

interface CommonProps {
  onPublished?: (workflowId: string) => void;
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex-1 flex items-center justify-center px-6 text-xs text-slate-500">{children}</div>;
}
const loading = <Centered><Loader2 aria-label="Loading" className="w-5 h-5 animate-spin" /></Centered>;

/** A chat thread in the main area. */
export function ChatThreadScreen({ threadId, ...rest }: { threadId: string } & CommonProps) {
  const { threads, supported, error } = useChatThreads();
  const live = useLiveThreads(threads);
  const thread = live.find((t) => t.id === threadId);
  if (thread) return <Workspace thread={thread} {...rest} />;
  if (error) return <Centered><p role="alert" className="text-red-400">{error}</p></Centered>;
  return supported === undefined ? loading : <Centered>This thread does not exist any more.</Centered>;
}

/** A draft in the main area: next to the thread that made it, or alone. */
export function DraftScreen({ workflowId, ...rest }: { workflowId: string } & CommonProps) {
  const nav = useShellNav();
  const { threads, supported, error } = useChatThreads();
  const live = useLiveThreads(threads);
  const thread = live.find((t) => t.workflows?.includes(workflowId));
  if (supported === undefined && !error) return loading;
  if (thread) return <Workspace thread={thread} startWith={workflowId} {...rest} />;
  return (
    <div className="flex-1 min-h-0 flex">
      <DraftPane workflowId={workflowId} onOpenWorkflow={(id) => nav.openItem({ kind: "workflow", id })} {...rest} />
    </div>
  );
}

/** The conversation, and on its right the workflow it is working on. */
function Workspace({ thread, startWith, onPublished }: { thread: ChatThread; startWith?: string } & CommonProps) {
  const nav = useShellNav();
  const draftIds = useThreadSessionField(thread.id, "draftIds");
  const streaming = useThreadSessionField(thread.id, "streaming");
  const stored = useWorkflowDrafts();
  const [canvas, setCanvas] = usePersistentBoolean(CANVAS_KEY, true);
  const [picked, setPicked] = useState<string | null>(startWith ?? null);
  // Published here: its pane, which says so, stays until there is another draft to show.
  const [published, setPublished] = useState<{ id: string; name: string } | null>(null);

  const drafts = [...new Set([
    ...draftIds,
    ...(thread.workflows ?? []).filter((id) => stored.some((d) => d.workflow_id === id)).reverse(),
  ])];
  const shown = picked && drafts.includes(picked) ? picked : drafts[0] ?? published?.id;
  const nameOf = (id: string) => stored.find((d) => d.workflow_id === id)?.name || id;

  const view = (
    <ThreadView key={thread.id} thread={thread} actions={shown && (
      <button type="button" aria-pressed={canvas} onClick={() => setCanvas(!canvas)}
        title={canvas ? "Show only the chat" : "Show the workflow draft next to the chat"}
        className="flex items-center gap-1.5 px-2 py-1 rounded-lg border border-slate-700 hover:bg-slate-800 text-[11px] font-semibold text-slate-300 whitespace-nowrap transition-colors">
        {canvas ? <PanelRightClose className="w-3.5 h-3.5" /> : <PanelRightOpen className="w-3.5 h-3.5" />}
        {canvas ? "Hide canvas" : "Show canvas"}
      </button>
    )} />
  );
  if (!shown) return <div className="flex-1 min-h-0 flex">{view}</div>;
  if (!canvas) {
    return (
      <div className="flex-1 min-h-0 flex flex-col">
        {drafts.length > 0 && (
          <p className="shrink-0 flex items-center gap-2 border-b border-amber-800/60 bg-amber-950/30 px-4 py-1.5 text-[11px] text-amber-200">
            <FilePen aria-hidden className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Not live yet: this thread has {drafts.length === 1 ? `a draft of "${nameOf(drafts[0])}"` : `${drafts.length} workflow drafts`}. Show the canvas to publish or discard.</span>
          </p>
        )}
        <div className="flex-1 min-h-0 flex">{view}</div>
      </div>
    );
  }
  return (
    <SplitPane left={view} right={
      <div className="flex-1 min-w-0 flex flex-col">
        {published && published.id !== shown && (
          <p role="status" className="shrink-0 border-b border-slate-800 px-3 py-1.5 text-[11px] text-emerald-300">&quot;{published.name}&quot; is published.</p>
        )}
        {drafts.length > 1 && (
          <label className="shrink-0 flex items-center gap-2 border-b border-slate-800 px-3 py-1.5 text-[11px] text-slate-400">
            Draft
            <select value={shown} onChange={(e) => setPicked(e.target.value)}
              className="min-w-0 flex-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-xs text-slate-200">
              {drafts.map((id) => <option key={id} value={id}>{nameOf(id)}</option>)}
            </select>
          </label>
        )}
        <DraftPane key={shown} workflowId={shown} busy={streaming || thread.status === "working"}
          onOpenWorkflow={(id) => nav.openItem({ kind: "workflow", id })}
          onPublished={(id) => { setPublished({ id, name: nameOf(id) }); onPublished?.(id); }} />
      </div>
    } />
  );
}

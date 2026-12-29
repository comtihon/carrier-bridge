"use client";

import { useContext, useState } from "react";
import { BotMessageSquare, Loader2, Plus, X } from "lucide-react";
import { useChatThreads } from "@/hooks/useChatThreads";
import { ChatPanel } from "../ChatPanel";
import { DockContext, PanelPinButton } from "../panels/dock";
import { ThreadList } from "./ThreadList";
import { useNewThread } from "./useNewThread";

interface Props {
  /** The open thread. */
  selectedId: string | null;
  onOpenThread: (threadId: string) => void;
  onOpenDraft: (workflowId: string) => void;
  onThreadDeleted: (threadId: string) => void;
  /** Only the chat of a backend without threads: show the run it started. */
  onWorkflowStarted: (runId: string) => void;
  onClose: () => void;
}

/**
 * The Copilot panel: the thread history. The conversation itself is in the
 * main area. A backend without threads keeps the one-conversation panel.
 */
export function CopilotPanel(props: Props) {
  const { supported } = useChatThreads();
  // Decided once: a backend that is updated meanwhile must not take away the
  // conversation the old panel holds.
  const [legacy, setLegacy] = useState(false);
  if (supported === false && !legacy) setLegacy(true);
  if (legacy) {
    return (
      <ChatPanel onWorkflowStarted={props.onWorkflowStarted} onClose={props.onClose}
        headerActions={<PanelPinButton id="copilot" />} />
    );
  }
  return <ThreadsPanel {...props} />;
}

function ThreadsPanel({ selectedId, onOpenThread, onOpenDraft, onThreadDeleted, onClose }: Props) {
  const { supported, error, reload } = useChatThreads();
  const dock = useContext(DockContext);
  const { start, busy, error: startError } = useNewThread(onOpenThread);
  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center gap-2 px-3 py-3 border-b border-slate-800 shrink-0">
        <BotMessageSquare className="w-4 h-4 text-sky-400" />
        <button type="button" onClick={() => dock?.showScreen("copilot")} title="Show the Copilot main screen"
          className="text-xs font-bold text-white flex-1 min-w-0 text-left truncate hover:text-sky-300 transition-colors">
          Copilot
        </button>
        {supported && (
          <button type="button" onClick={start} disabled={busy} title="New thread" aria-label="New thread"
            className="flex items-center gap-1 px-2 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-semibold disabled:opacity-50 transition-colors">
            {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" />}New
          </button>
        )}
        <PanelPinButton id="copilot" />
        <button type="button" onClick={onClose} title="Close chat" aria-label="Close chat"
          className="p-1 rounded-sm hover:bg-slate-800 text-slate-500 hover:text-slate-200 transition-colors">
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      {startError && <p role="alert" className="px-3 py-2 text-xs text-red-400">{startError}</p>}
      {supported ? (
        <ThreadList selectedId={selectedId} onOpen={onOpenThread} onOpenDraft={onOpenDraft} onDeleted={onThreadDeleted} />
      ) : error ? (
        <div className="px-3 py-6 text-center space-y-2">
          <p role="alert" className="text-xs text-red-400 wrap-break-word">Could not load your threads: {error}</p>
          <button type="button" onClick={() => void reload()} className="text-xs text-sky-400 hover:underline">Try again</button>
        </div>
      ) : (
        <p role="status" className="px-3 py-6 flex items-center justify-center gap-2 text-xs text-slate-500">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />Loading threads…
        </p>
      )}
    </div>
  );
}

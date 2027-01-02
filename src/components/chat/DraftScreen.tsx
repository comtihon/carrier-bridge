"use client";

import { useChats } from "@/hooks/useChatSessions";
import { useShellNav } from "../shell/nav";
import { toolCls } from "./ChatToolbar";
import { DraftPane } from "./DraftPane";

/** A workflow draft alone in the main area, with the way to the chat that made it. */
export function DraftScreen({ workflowId, hasChat, onPublished }: {
  workflowId: string;
  hasChat: boolean;
  onPublished: () => void;
}) {
  const nav = useShellNav();
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {hasChat && <ChatOf workflowId={workflowId} onOpen={(id) => nav.openItem({ kind: "session", id })} />}
      <div className="flex min-h-0 flex-1">
        <DraftPane workflowId={workflowId} onOpenWorkflow={(id) => nav.openItem({ kind: "workflow", id })} onPublished={onPublished} />
      </div>
    </div>
  );
}

function ChatOf({ workflowId, onOpen }: { workflowId: string; onOpen: (id: string) => void }) {
  const session = useChats().sessions?.find(({ drafts }) => drafts?.includes(workflowId));
  if (!session) return null;
  return (
    <div className="flex shrink-0 justify-end border-b border-slate-800 bg-slate-900/60 px-2 py-1">
      <button type="button" onClick={() => onOpen(session.id)} className={toolCls}>Open its chat</button>
    </div>
  );
}

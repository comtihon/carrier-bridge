"use client";

import { FilePen } from "lucide-react";
import { useWorkflowDrafts } from "@/hooks/useChatThreads";

/** Over the editor of a live workflow the caller has an unpublished draft of. */
export function WorkflowDraftNotice({ workflowId, onOpen }: { workflowId: string; onOpen: () => void }) {
  const draft = useWorkflowDrafts().find((d) => d.workflow_id === workflowId);
  if (!draft) return null;
  return (
    <div role="status" className="shrink-0 flex items-center gap-2 border-b border-amber-800/60 bg-amber-950/30 px-4 py-1.5 text-[11px] text-amber-200">
      <FilePen aria-hidden className="w-3.5 h-3.5 shrink-0" />
      <span className="flex-1">This is the live workflow. You also have a draft of it from the chat that is not published.</span>
      <button type="button" onClick={onOpen}
        className="px-2 py-1 rounded-lg border border-amber-700 hover:bg-amber-900/40 font-semibold transition-colors">Open draft</button>
    </div>
  );
}

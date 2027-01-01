"use client";

import { useState } from "react";
import { FilePen, Pencil, Trash2 } from "lucide-react";
import { clsx } from "clsx";
import { useChatThreads, useWorkflowDrafts } from "@/hooks/useChatThreads";
import { deleteChatThread, renameChatThread, type ChatThread } from "@/lib/chatApi";
import { formatAgo } from "@/lib/runners";
import { useChatSessions, useLiveThreads } from "./chatContext";
import { ConfirmDialog } from "./ConfirmDialog";
import { ThreadStatusBadge } from "./ThreadStatusBadge";

export const threadTitle = (thread: Pick<ChatThread, "title"> | undefined) => thread?.title?.trim() || "New thread";

/** The caller's conversations, and the drafts no conversation leads to. */
export function ThreadList({ selectedId, onOpen, onOpenDraft, onDeleted }: {
  selectedId: string | null;
  onOpen: (threadId: string) => void;
  onOpenDraft: (workflowId: string) => void;
  onDeleted: (threadId: string) => void;
}) {
  const sessions = useChatSessions();
  const { threads: stored, reload } = useChatThreads();
  const threads = useLiveThreads(stored);
  const drafts = useWorkflowDrafts();
  const drafted = new Set(threads.flatMap((t) => t.workflows ?? []));
  const orphans = drafts.filter((d) => !drafted.has(d.workflow_id));
  const [renaming, setRenaming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<ChatThread | null>(null);

  async function rename(thread: ChatThread, title: string) {
    const renamed = await renameChatThread(thread.id, title);
    sessions.renamed(renamed);
    await reload((before) => before?.map((t) => (t.id === thread.id ? { ...t, ...renamed } : t)), { revalidate: false });
    setRenaming(null);
  }

  async function remove(thread: ChatThread) {
    await deleteChatThread(thread.id);
    sessions.forget(thread.id);
    setDeleting(null);
    onDeleted(thread.id);
    await reload((before) => before?.filter((t) => t.id !== thread.id), { revalidate: false });
  }

  return (
    <div className="flex-1 overflow-y-auto p-2 space-y-3">
      {threads.length === 0 ? (
        <p className="py-6 text-center text-xs text-slate-500">No threads yet. Start one with New.</p>
      ) : (
        <ul aria-label="Threads" className="space-y-1">
          {threads.map((thread) => (
            <li key={thread.id} className={clsx(
              "group rounded-lg border transition-colors",
              thread.id === selectedId ? "border-sky-700 bg-sky-950/40" : "border-transparent hover:bg-slate-800/60",
            )}>
              {renaming === thread.id ? (
                <RenameForm title={threadTitle(thread)} onSave={(title) => rename(thread, title)} onCancel={() => setRenaming(null)} />
              ) : (
                <div className="flex items-start">
                  <button type="button" onClick={() => onOpen(thread.id)} aria-current={thread.id === selectedId || undefined}
                    className="flex-1 min-w-0 px-2 py-1.5 text-left">
                    <span className="block truncate text-xs text-slate-200" title={threadTitle(thread)}>{threadTitle(thread)}</span>
                    <span className="flex flex-wrap items-center gap-x-2">
                      <ThreadStatusBadge status={thread.status} error={thread.error} />
                      {thread.updated_at && <span className="text-[10px] text-slate-500">{formatAgo(thread.updated_at)}</span>}
                      {thread.workflows?.some((id) => drafts.some((d) => d.workflow_id === id)) && (
                        <span className="text-[10px] font-medium text-amber-300" title="It made a workflow draft that is not published">Draft</span>
                      )}
                    </span>
                  </button>
                  <span className="flex pt-1 pr-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
                    <button type="button" onClick={() => setRenaming(thread.id)} title="Rename" aria-label={`Rename ${threadTitle(thread)}`}
                      className="p-1 rounded-sm text-slate-500 hover:text-slate-200 hover:bg-slate-800">
                      <Pencil className="w-3 h-3" />
                    </button>
                    <button type="button" onClick={() => setDeleting(thread)} title="Delete" aria-label={`Delete ${threadTitle(thread)}`}
                      className="p-1 rounded-sm text-slate-500 hover:text-red-400 hover:bg-slate-800">
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </span>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {orphans.length > 0 && (
        <section aria-label="Other drafts" className="space-y-1">
          <h3 className="px-2 text-[10px] font-semibold uppercase tracking-wide text-slate-500">Other unpublished drafts</h3>
          {orphans.map((draft) => (
            <button key={draft.workflow_id} type="button" onClick={() => onOpenDraft(draft.workflow_id)}
              className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-slate-800/60 text-left">
              <FilePen className="w-3.5 h-3.5 shrink-0 text-amber-300" />
              <span className="truncate text-xs text-slate-200">{draft.name || draft.workflow_id}</span>
            </button>
          ))}
        </section>
      )}
      {deleting && (
        <ConfirmDialog title="Delete this thread?" confirm="Delete thread"
          onConfirm={() => remove(deleting)} onClose={() => setDeleting(null)}>
          The conversation &quot;{threadTitle(deleting)}&quot; is deleted for good.
          {deleting.status === "working" && " The agent is still working in it and is stopped."}
        </ConfirmDialog>
      )}
    </div>
  );
}

export function RenameForm({ label = "Thread name", title, onSave, onCancel }: { label?: string; title: string; onSave: (title: string) => Promise<void>; onCancel: () => void }) {
  const [value, setValue] = useState(title);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const next = value.trim();
    if (!next || next === title) return onCancel();
    setBusy(true);
    try {
      await onSave(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rename failed");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="p-1.5 space-y-1">
      <input autoFocus aria-label={label} value={value} disabled={busy} maxLength={200}
        onChange={(e) => setValue(e.target.value)}
        onFocus={(e) => e.target.select()}
        onKeyDown={(e) => { if (e.key === "Escape") onCancel(); }}
        className="w-full bg-slate-800 border border-slate-700 rounded-md px-2 py-1 text-xs text-slate-200 focus:outline-hidden focus:border-sky-500" />
      {error && <p role="alert" className="text-[11px] text-red-400">{error}</p>}
      <div className="flex justify-end gap-1">
        <button type="button" onClick={onCancel} className="px-2 py-0.5 text-[11px] text-slate-400 hover:text-slate-200">Cancel</button>
        <button type="submit" disabled={busy} className="px-2 py-0.5 rounded-md bg-sky-600 hover:bg-sky-500 text-[11px] font-semibold text-white disabled:opacity-50">Rename</button>
      </div>
    </form>
  );
}

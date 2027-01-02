"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, FilePen, Loader2, Rocket, Trash2, X } from "lucide-react";
import { clsx } from "clsx";
import { useForgetDraft, useWorkflowDraft } from "@/hooks/useDrafts";
import { isApiStatus } from "@/lib/api";
import { discardWorkflowDraft, publishWorkflowDraft, type WorkflowDraft } from "@/lib/chatApi";
import type { DraftEdit } from "@/lib/draftCanvas";
import { ConfirmDialog } from "./ConfirmDialog";
import { DraftCanvas } from "./DraftCanvas";

interface Props {
  workflowId: string;
  /** The assistant is still editing it. */
  busy?: boolean;
  onOpenWorkflow: (workflowId: string) => void;
  /** What the latest turn of the chat changed, when it was watched. */
  edits?: DraftEdit[];
  onPublished?: (workflowId: string) => void;
  onDiscarded?: (workflowId: string) => void;
}

const NO_EDITS: DraftEdit[] = [];

/** A workflow draft: what it looks like, and the only way it becomes live. */
export function DraftPane({ workflowId, busy = false, edits = NO_EDITS, onOpenWorkflow, onPublished, onDiscarded }: Props) {
  const { draft, error, reload } = useWorkflowDraft(workflowId);
  const [published, setPublished] = useState<string | null>(null);
  if (published !== null && !draft) {
    return (
      <Centered>
        <CheckCircle2 className="w-6 h-6 text-emerald-400" />
        <p role="status" className="text-sm text-slate-200">&quot;{published}&quot; is published: the live workflow has these changes now.</p>
        <OpenWorkflow onClick={() => onOpenWorkflow(workflowId)} />
      </Centered>
    );
  }
  if (error) {
    return (
      <Centered>
        <p role="alert" className="text-xs text-red-400">Could not load the draft: {error}</p>
        <button type="button" onClick={() => void reload()} className="text-xs text-sky-400 hover:underline">Try again</button>
      </Centered>
    );
  }
  if (draft === undefined) return <Centered><Loader2 aria-label="Loading the draft" className="w-5 h-5 animate-spin text-slate-500" /></Centered>;
  if (draft === null) {
    return <Centered><p className="text-xs text-slate-500">There is no draft any more: it was published or discarded.</p></Centered>;
  }
  return (
    <DraftContent draft={draft} busy={busy} edits={edits} reload={() => reload()} onOpenWorkflow={onOpenWorkflow}
      onDiscarded={() => { setPublished(null); onDiscarded?.(workflowId); }}
      onPublished={() => { setPublished(draft.name || draft.workflow_id); onPublished?.(workflowId); }} />
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex-1 flex flex-col items-center justify-center gap-3 px-6 text-center">{children}</div>;
}

function OpenWorkflow({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className="px-2.5 py-1 rounded-lg border border-slate-700 hover:bg-slate-800 text-xs font-semibold text-slate-300 transition-colors">
      Open live workflow
    </button>
  );
}

function DraftContent({ draft, busy, edits, reload, onOpenWorkflow, onPublished, onDiscarded }: {
  draft: WorkflowDraft;
  busy: boolean;
  edits: DraftEdit[];
  reload: () => Promise<WorkflowDraft | null | undefined>;
  onOpenWorkflow: (workflowId: string) => void;
  onPublished: () => void;
  onDiscarded: () => void;
}) {
  const { workflow_id: id, is_new: isNew, revision, live_changed: liveChanged, definition } = draft;
  const name = draft.name || id;
  const forget = useForgetDraft();
  const [dialog, setDialog] = useState<"overwrite" | "discard" | null>(null);
  // Who or what changed the live workflow, in the backend's words.
  const [conflict, setConflict] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stepId, setStepId] = useState<string | null>(null);
  const steps = Array.isArray(definition.steps) ? definition.steps as Array<Record<string, unknown>> : [];
  const step = steps.find((s) => s.id === stepId);
  const problems = draft.problems ?? [];
  const notes = draft.notes ?? [];

  async function send(overwrite: boolean) {
    await publishWorkflowDraft(id, { revision, ...(overwrite ? { overwrite } : {}) });
    onPublished();
    forget(id);
  }

  /** Read the draft again after a refusal, to tell why and to show its problems. */
  async function explain(err: unknown, overwrite: boolean): Promise<void> {
    const message = err instanceof Error ? err.message : "Publishing failed";
    const now = await reload().catch(() => undefined);
    if (now === null) return;
    if (isApiStatus(err, 409)) {
      if (now && now.revision !== revision) return setError("The draft was edited meanwhile. Look at it again, then publish.");
      if (!overwrite) {
        setConflict(message);
        return setDialog("overwrite");
      }
    }
    setError(message);
  }

  async function publish() {
    setError(null);
    // Known already: ask before trying.
    if (liveChanged) return setDialog("overwrite");
    setPublishing(true);
    try {
      await send(false);
    } catch (err) {
      await explain(err, false);
    } finally {
      setPublishing(false);
    }
  }

  async function overwrite() {
    try {
      await send(true);
    } catch (err) {
      await explain(err, true);
      setDialog(null);
    }
  }

  async function discard() {
    await discardWorkflowDraft(id).catch((err: unknown) => {
      // Gone already is what was asked for.
      if (!isApiStatus(err, 404)) throw err;
    });
    onDiscarded();
    forget(id);
  }

  const wait = busy ? "Wait until the answer is finished" : undefined;
  return (
    <section aria-label="Workflow draft" className="flex-1 min-w-0 flex flex-col">
      <header className="shrink-0 border-b-2 border-dashed border-amber-600/70 bg-amber-950/30 px-3 py-2 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-sm bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold uppercase text-black">
            <FilePen aria-hidden className="w-3 h-3" />Draft, not live
          </span>
          <h3 className="min-w-0 flex-1 truncate text-xs font-semibold text-white" title={name}>{name}</h3>
          <button type="button" onClick={() => setDialog("discard")} disabled={busy || publishing} title={wait}
            className="flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-700 hover:bg-slate-800 text-[11px] font-semibold text-slate-300 disabled:opacity-50 transition-colors">
            <Trash2 className="w-3 h-3" />Discard
          </button>
          <button type="button" onClick={() => void publish()} disabled={busy || publishing} title={wait}
            className="flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-[11px] font-semibold text-white disabled:opacity-50 transition-colors">
            {publishing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Rocket className="w-3 h-3" />}Publish
          </button>
        </div>
        <p className="text-[11px] text-amber-200/90">
          {isNew
            ? "A new workflow. It does not exist for anyone else until you publish it."
            : "The live workflow stays as it is until you publish."}
          {!isNew && (
            <> <button type="button" onClick={() => onOpenWorkflow(id)} className="text-sky-400 hover:underline">Open live workflow</button></>
          )}
        </p>
        {liveChanged && (
          <p className="flex items-start gap-1.5 text-[11px] text-amber-300">
            <AlertTriangle aria-hidden className="w-3 h-3 mt-0.5 shrink-0" />The live workflow was changed after this draft was begun.
          </p>
        )}
      </header>

      {error && (
        <p role="alert" className="shrink-0 border-b border-red-900/60 bg-red-950/40 px-3 py-2 text-xs text-red-300 whitespace-pre-wrap wrap-break-word">
          Not published. {error}
        </p>
      )}
      {problems.length > 0 && (
        <ul aria-label="Problems of the draft" className="shrink-0 max-h-32 overflow-y-auto border-b border-slate-800 px-3 py-2 space-y-1">
          {problems.map((problem, i) => (
            <li key={i} className={clsx("text-[11px] wrap-break-word", problem.severity === "error" ? "text-red-300" : "text-amber-300")}>
              <span className="font-semibold">{problem.severity === "error" ? "Error" : "Note"}</span>
              {problem.step_id && (
                <> in <button type="button" onClick={() => setStepId(problem.step_id ?? null)} className="font-mono underline underline-offset-2">{problem.step_id}</button></>
              )}
              : {problem.message}
            </li>
          ))}
        </ul>
      )}

      <div className="relative flex-1 min-h-0">
        <DraftCanvas definition={definition} edits={edits} lastNote={notes[notes.length - 1]?.text} onStepClick={setStepId} />
      </div>

      {step && (
        <div className="shrink-0 h-2/5 flex flex-col border-t border-slate-800">
          <div className="flex items-center gap-2 px-3 py-1.5">
            <h4 className="flex-1 truncate font-mono text-[11px] text-slate-300">{String(step.id)}</h4>
            <button type="button" onClick={() => setStepId(null)} title="Close step" aria-label="Close step"
              className="p-1 rounded-sm text-slate-500 hover:text-slate-200 hover:bg-slate-800"><X className="w-3.5 h-3.5" /></button>
          </div>
          <pre className="flex-1 overflow-auto px-3 pb-3 text-[11px] text-slate-300 whitespace-pre-wrap wrap-break-word">{JSON.stringify(step, null, 2)}</pre>
        </div>
      )}
      {notes.length > 0 && (
        <details className="shrink-0 border-t border-slate-800 px-3 py-1.5">
          <summary className="cursor-pointer text-[11px] text-slate-400">{notes.length} {notes.length === 1 ? "edit" : "edits"}</summary>
          <ol className="mt-1 max-h-32 overflow-y-auto space-y-0.5 list-decimal pl-5 text-[11px] text-slate-400">
            {notes.map((note, i) => <li key={i}>{note.text}</li>)}
          </ol>
        </details>
      )}

      {dialog === "overwrite" && (
        <ConfirmDialog title="The live workflow has changed" confirm="Publish and overwrite" onConfirm={overwrite} onClose={() => setDialog(null)}>
          {conflict && <p className="mb-2 text-slate-300">{conflict}</p>}
          The live version of &quot;{name}&quot; is not the one this draft was begun from. Publishing replaces it with the draft.
          To keep what others changed, cancel and look at the live workflow first.
        </ConfirmDialog>
      )}
      {dialog === "discard" && (
        <ConfirmDialog title="Discard this draft?" confirm="Discard draft" onConfirm={discard} onClose={() => setDialog(null)}>
          {isNew ? <>The new workflow &quot;{name}&quot; is lost.</> : <>The changes to &quot;{name}&quot; are lost. The live workflow stays as it is.</>}
        </ConfirmDialog>
      )}
    </section>
  );
}

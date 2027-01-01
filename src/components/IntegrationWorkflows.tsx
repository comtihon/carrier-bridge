"use client";

/**
 * UI pieces for integration-managed workflows and workflow copies: the
 * "Default · gbrain" / "Copy · gbrain" badge, a small modal shell, and the
 * "Duplicate workflow" dialog shared by the workflows panel and the editor.
 */

import React, { useEffect, useId, useRef, useState } from "react";
import { Copy, Loader2, PlugZap, X } from "lucide-react";
import { clsx } from "clsx";
import { duplicateWorkflow } from "@/lib/api";
import type { ApiWorkflowDefinition, IntegrationWorkflowFields, ItemSource } from "@/lib/types";
import { SourceBadge, SourceNotice } from "./SourceBadge";
import { copyNameOf, integrationBadgeLabel, integrationLabel, integrationOf, isManagedDefault } from "@/lib/integrationWorkflows";
import { dsFieldCls } from "./fieldStyles";

/** Text badge (never colour alone) for a default workflow or a copy of one. */
export function IntegrationWorkflowBadge({ workflow, className }: {
  workflow: IntegrationWorkflowFields | null | undefined;
  className?: string;
}) {
  const label = integrationBadgeLabel(workflow);
  if (!label) return null;
  const managed = isManagedDefault(workflow);
  return (
    <span data-testid="integration-workflow-badge"
      title={managed
        ? "Default workflow of the integration: \"Recreate default workflows\" resets it. Duplicate it to keep changes."
        : "Copy of an integration workflow: admin-only, never touched by \"Recreate default workflows\"."}
      className={clsx(
        "inline-flex items-center gap-0.5 shrink-0 px-1.5 py-px rounded-sm text-[9px] font-semibold border",
        managed ? "border-emerald-800 bg-emerald-950/50 text-emerald-300" : "border-slate-600 bg-slate-800/60 text-slate-300",
        className,
      )}>
      <PlugZap className="w-2.5 h-2.5" aria-hidden />{label}
    </span>
  );
}

/** What Tab can reach inside a dialog, in order. */
const FOCUSABLE = "a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex='0']";

/** Tab goes round inside the dialog: what is behind it is not usable anyway. */
function keepTabInside(e: KeyboardEvent, dialog: HTMLElement) {
  const inside = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)];
  const edge = e.shiftKey ? inside[0] : inside.at(-1);
  const active = document.activeElement;
  // Another dialog on top of this one has the focus.
  if (active !== document.body && !dialog.contains(active)) return;
  if (inside.length > 0 && active !== edge && active !== dialog && active !== document.body) return;
  e.preventDefault();
  (e.shiftKey ? inside.at(-1) : inside[0])?.focus();
}

/** Modal: closable with Escape and the backdrop, focus goes into it and back to the opener. `lg` is for content to read. */
export function ModalShell({ title, size = "md", onClose, children }: {
  title: string;
  size?: "md" | "lg";
  onClose: () => void;
  children: React.ReactNode;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    const opener = typeof document !== "undefined" ? document.activeElement as HTMLElement | null : null;
    // A dialog with a field of its own moves the focus there itself, afterwards.
    if (!dialogRef.current?.contains(opener)) dialogRef.current?.focus();
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
      if (e.key === "Tab" && dialogRef.current) keepTabInside(e, dialogRef.current);
    };
    document.addEventListener("keydown", handler);
    return () => {
      document.removeEventListener("keydown", handler);
      opener?.focus?.();
    };
  }, []);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60"
      onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title}
        className={clsx(
          "w-full bg-slate-900 border border-slate-700 rounded-xl shadow-2xl focus:outline-hidden",
          size === "lg" ? "max-w-2xl max-h-[85dvh] flex flex-col" : "max-w-md",
        )}
        onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-5 pt-4 pb-3 border-b border-slate-800">
          <p className="flex-1 min-w-0 truncate text-sm font-semibold text-slate-100">{title}</p>
          <button type="button" onClick={onClose} title="Close" aria-label="Close"
            className="p-1 rounded-sm hover:bg-slate-800 text-slate-500 hover:text-slate-200 transition-colors">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className={clsx("p-5 space-y-4", size === "lg" && "min-h-0 overflow-y-auto")}>{children}</div>
      </div>
    </div>
  );
}

/**
 * Name the copy and create it. The copy starts disabled; a copy of an
 * integration workflow stays admin-only but is never reset by "Recreate".
 */
export function DuplicateWorkflowDialog({ workflow, onClose, onDuplicated }: {
  workflow: { id: string; name: string } & IntegrationWorkflowFields;
  onClose: () => void;
  onDuplicated: (copy: ApiWorkflowDefinition) => void;
}) {
  const [name, setName] = useState(copyNameOf(workflow.name));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  // The dialog's only input gets focus; ModalShell hands it back to the opener.
  useEffect(() => { inputRef.current?.select(); inputRef.current?.focus(); }, []);
  const integration = integrationOf(workflow);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onDuplicated(await duplicateWorkflow(workflow.id, name));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Duplicate failed");
      setBusy(false);
    }
  }

  return (
    <ModalShell title="Duplicate workflow" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)} className="space-y-3">
        <div className="space-y-1">
          <label htmlFor={inputId} className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Name of the copy</label>
          <input id={inputId} ref={inputRef} type="text" value={name} onChange={(e) => setName(e.target.value)}
            className={dsFieldCls} />
        </div>
        <p className="text-[11px] text-slate-400 leading-relaxed" data-testid="duplicate-disabled-note">
          The copy gets a new id and starts <span className="font-semibold text-amber-300">disabled</span>: no trigger
          or schedule fires until you enable it.
          {integration && (
            <> It stays a {integrationLabel(integration)} workflow, visible to integration admins only, and
              &quot;Recreate default workflows&quot; never touches it.</>
          )}
        </p>
        {error && <p role="alert" className="text-[11px] text-red-400 whitespace-pre-wrap">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose}
            className="px-3 py-1.5 text-xs rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700 transition-colors">
            Cancel
          </button>
          <button type="submit" disabled={busy}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg bg-violet-700 text-white hover:bg-violet-600 disabled:opacity-50 transition-colors">
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Copy className="w-3.5 h-3.5" />}
            Duplicate
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

/**
 * The strip above an open workflow: its integration badge, what "managed"
 * means for edits, and the Duplicate action.
 */
export function WorkflowIntegrationBar({ workflow, onDuplicate, notice, source, children }: {
  workflow: { id: string; name: string } & IntegrationWorkflowFields;
  onDuplicate: () => void;
  /** E.g. "Copy created — it starts disabled." after a duplicate. */
  notice?: string | null;
  /** The definition repository the workflow comes from, if any. */
  source?: ItemSource | null;
  /** What the bar begins with. */
  children?: React.ReactNode;
}) {
  const managed = isManagedDefault(workflow);
  const integration = integrationOf(workflow);
  return (
    <div className="flex items-center gap-2 px-4 py-1.5 border-b border-slate-800 bg-slate-900/40 shrink-0 text-[11px]"
      data-testid="workflow-integration-bar">
      {children}
      <IntegrationWorkflowBadge workflow={workflow} />
      <SourceBadge source={source} />
      {source && <SourceNotice source={source} className="py-0.5! px-2! min-w-0" />}
      {managed && integration && (
        <span className="text-slate-400 truncate">
          Managed by the {integrationLabel(integration)} integration: &quot;Recreate default workflows&quot; resets your
          edits. Duplicate it to keep a version of your own.
        </span>
      )}
      {notice && <span role="status" className="text-emerald-400 truncate">{notice}</span>}
      <span className="flex-1" />
      <button type="button" onClick={onDuplicate}
        className="flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-300 font-semibold transition-colors">
        <Copy className="w-3 h-3" />Duplicate
      </button>
    </div>
  );
}

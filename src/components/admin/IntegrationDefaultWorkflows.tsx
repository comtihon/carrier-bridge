"use client";

/**
 * An integration's default workflows on its admin page. Generic over the
 * integration: gbrain uses it now, Sentry and GitHub will reuse it.
 *
 * Each default is listed with its state (default / modified / missing), an
 * on/off toggle and a link to open it. "Recreate default workflows" resets
 * every managed default to the pack version — keeping whether it is on or
 * off — and re-creates the missing ones. Copies are never touched.
 */

import { useState } from "react";
import { ExternalLink, Loader2, Power, PowerOff, RotateCcw, Workflow } from "lucide-react";
import { clsx } from "clsx";
import { isApiStatus, recreateDefaultWorkflows, setWorkflowEnabled } from "@/lib/api";
import type { DefaultWorkflowEntry, DefaultWorkflowState } from "@/lib/types";
import { integrationLabel } from "@/lib/integrationWorkflows";
import { useDefaultWorkflows } from "@/hooks/useDefaultWorkflows";
import { ModalShell } from "../IntegrationWorkflows";
import { ErrorLine } from "./IntegrationSettingsParts";

const STATE_TEXT: Record<DefaultWorkflowState, { label: string; cls: string; hint: string }> = {
  default: { label: "Default", cls: "border-emerald-800 text-emerald-300", hint: "Matches the integration's version." },
  modified: { label: "Modified", cls: "border-amber-700 text-amber-300", hint: "Edited since it was created; Recreate resets it." },
  missing: { label: "Missing", cls: "border-red-800 text-red-300", hint: "Deleted; Recreate creates it again." },
};

function errorText(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

export function IntegrationDefaultWorkflows({ integration, onOpenWorkflow, teamId, title }: {
  /** Integration name as the API spells it, e.g. "gbrain". */
  integration: string;
  /** Open a workflow in the editor. Without it, rows show no link. */
  onOpenWorkflow?: (id: string) => void;
  /** The team brain whose defaults these are; omitted = the global brain. */
  teamId?: string | null;
  /** Heading; defaults to "Default workflows". */
  title?: string;
}) {
  const { entries, error, isLoading, reload } = useDefaultWorkflows(integration, teamId);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toggling, setToggling] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const label = integrationLabel(integration);

  async function recreate() {
    setBusy(true);
    setActionError(null);
    setNotice(null);
    try {
      const res = await recreateDefaultWorkflows(integration, teamId);
      const recreated = res?.recreated?.length ?? 0;
      const created = res?.created?.length ?? 0;
      const switchedOn = res?.switched_on ?? [];
      setNotice(`Reset ${recreated} and created ${created} default workflow${recreated + created === 1 ? "" : "s"}.${
        switchedOn.length ? ` Switched on, as they took over work of one that was on: ${switchedOn.join(", ")}.` : ""}`);
      await reload();
    } catch (err) {
      setActionError(errorText(err, "Recreate failed"));
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  async function toggle(entry: DefaultWorkflowEntry) {
    if (!entry.workflow_id) return;
    const id = entry.workflow_id;
    setToggling(id);
    setActionError(null);
    setNotice(null);
    try {
      await setWorkflowEnabled(id, !entry.enabled);
      await reload();
    } catch (err) {
      setActionError(errorText(err, "Could not change the workflow"));
    } finally {
      setToggling(null);
    }
  }

  const forbidden = isApiStatus(error, 403);
  const notFound = isApiStatus(error, 404);
  // 409: the integration is not configured for this scope yet — nothing to list.
  const notConfigured = isApiStatus(error, 409);

  return (
    <section className="space-y-3" aria-label={title ?? "Default workflows"}
      data-testid={`${integration}-default-workflows${teamId ? `-${teamId}` : ""}`}>
      <div className="flex items-center gap-2">
        <Workflow className="w-4 h-4 text-slate-200" />
        <h2 className="text-xs font-bold uppercase tracking-wide text-slate-400 flex-1">{title ?? "Default workflows"}</h2>
        {!forbidden && !notFound && !notConfigured && (
          <button type="button" onClick={() => setConfirming(true)} disabled={busy || isLoading}
            aria-label={`Recreate default workflows${title ? ` (${title})` : ""}`}
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-300 text-xs font-semibold disabled:opacity-40">
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
            Recreate default workflows
          </button>
        )}
      </div>
      {!teamId && !title && <p className="text-[11px] text-slate-400 leading-relaxed">
        carrier runs {label}&apos;s scheduled and triggered work as these workflows. They were created switched off
        when {label} was first connected; switch on the ones you want. Edit them freely, or duplicate one to keep a
        version that &quot;Recreate&quot; never resets.
      </p>}

      {forbidden ? (
        <p role="note" data-testid="default-workflows-forbidden"
          className="text-[11px] text-slate-400 bg-slate-800/60 border border-slate-700 rounded-sm px-2 py-1.5">
          Only admins who may change the {label} integration see its workflows.
        </p>
      ) : notFound ? (
        <p role="note" className="text-[11px] text-slate-500">
          This backend has no default workflows for {label}.
        </p>
      ) : notConfigured ? (
        <p role="note" data-testid="default-workflows-not-configured"
          className="text-[11px] text-slate-400 bg-slate-800/60 border border-slate-700 rounded-sm px-2 py-1.5">
          Connect {label} first: its default workflows are created, switched off, once the integration is configured.
        </p>
      ) : error ? (
        <ErrorLine error={errorText(error, "Could not load the default workflows")} />
      ) : entries === null ? (
        <p className="text-[11px] text-slate-500">Loading the default workflows…</p>
      ) : entries.length === 0 ? (
        <p className="text-[11px] text-slate-500">No default workflows for {label}.</p>
      ) : (
        <ul className="divide-y divide-slate-800 border border-slate-800 rounded-lg">
          {entries.map((e) => {
            const st = STATE_TEXT[e.state] ?? STATE_TEXT.default;
            const id = e.workflow_id;
            const elsewhere = !!e.per_server && !!e.scope && e.scope !== (teamId ?? "global");
            const outdated = !!e.pack_version && !!e.installed_version && e.pack_version !== e.installed_version;
            return (
              <li key={e.default_key} data-testid={`default-workflow-${e.default_key}`} data-state={e.state}
                className="flex items-center gap-2 px-3 py-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-xs font-semibold text-slate-200 truncate">{e.name || e.default_key}</span>
                    {e.name && <span className="text-[10px] font-mono text-slate-500 truncate">{e.default_key}</span>}
                    <span title={st.hint} className={clsx("px-1.5 py-px rounded-sm border text-[9px] font-semibold shrink-0", st.cls)}>
                      {st.label}
                    </span>
                    {e.per_server && (
                      <span title={`All brains on the same server share this workflow${elsewhere ? "; it belongs to another of them" : ""}.`}
                        className="px-1.5 py-px rounded-sm border border-slate-600 text-slate-300 text-[9px] font-semibold shrink-0">
                        {elsewhere ? "One per server, in another brain" : "One per server"}
                      </span>
                    )}
                    {outdated && (
                      <span data-testid={`default-workflow-${e.default_key}-update`}
                        title={`Installed ${e.installed_version}, the integration now ships ${e.pack_version}`}
                        className="px-1.5 py-px rounded-sm border border-sky-800 text-sky-300 text-[9px] font-semibold shrink-0">
                        Update available — recreate
                      </span>
                    )}
                  </div>
                  {e.description && <p className="text-[10px] text-slate-500 line-clamp-2">{e.description}</p>}
                  {!!e.duplicates?.length && (
                    <p className="text-[10px] text-amber-400 break-words">
                      Left-over copies, can be deleted: <span className="font-mono">{e.duplicates.join(", ")}</span>
                    </p>
                  )}
                </div>
                <span className="flex-1" />
                {id && (
                  <>
                    <button type="button" onClick={() => void toggle(e)} disabled={toggling === id}
                      aria-pressed={e.enabled}
                      aria-label={`${e.enabled ? "Disable" : "Enable"} ${e.name || e.default_key}`}
                      className={clsx(
                        "flex items-center gap-1 px-2 py-0.5 rounded-sm border text-[10px] font-semibold disabled:opacity-40",
                        e.enabled ? "border-emerald-800 text-emerald-300 hover:bg-emerald-950/40" : "border-slate-700 text-slate-400 hover:bg-slate-800",
                      )}>
                      {toggling === id ? <Loader2 className="w-3 h-3 animate-spin" />
                        : e.enabled ? <Power className="w-3 h-3" /> : <PowerOff className="w-3 h-3" />}
                      {e.enabled ? "On" : "Off"}
                    </button>
                    {onOpenWorkflow && (
                      <button type="button" onClick={() => onOpenWorkflow(id)}
                        aria-label={`Open ${e.name || e.default_key}`} title="Open in the editor"
                        className="p-1 rounded-sm hover:bg-slate-800 text-slate-500 hover:text-violet-300">
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {notice && <p role="status" className="text-[11px] text-emerald-400">{notice}</p>}
      <ErrorLine error={actionError} />

      {confirming && (
        <ModalShell title="Recreate default workflows?" onClose={() => { if (!busy) setConfirming(false); }}>
          <div className="space-y-2 text-[11px] text-slate-300 leading-relaxed">
            {title && <p className="font-semibold text-slate-200">{title}</p>}
            <p>
              Every default {label} workflow is reset to the integration&apos;s version: edits made to them are lost.
              Deleted defaults are created again (switched off).
            </p>
            <p>
              Each workflow keeps whether it is switched on or off.
              {entries?.some((e) => e.per_server) && " One that takes over work of a workflow that is on is switched on."}
            </p>
            <p className="text-slate-400">Copies you made with &quot;Duplicate&quot; are never touched.</p>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setConfirming(false)} disabled={busy}
              className="px-3 py-1.5 text-xs rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700">
              Cancel
            </button>
            <button type="button" onClick={() => void recreate()} disabled={busy}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg bg-red-700 text-white hover:bg-red-600 disabled:opacity-50">
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
              Recreate
            </button>
          </div>
        </ModalShell>
      )}
    </section>
  );
}

"use client";

/**
 * Property-panel fields for the two Sentry nodes.
 *
 * `sentry_trigger`: a Sentry webhook trigger. There is no URL or secret to set
 * per workflow — the integration has one webhook URL, verified with its client
 * secret — only which deliveries start this workflow, and how long one issue
 * stays deduplicated.
 *
 * `sentry`: one operation on one Sentry issue (status, assignee, comment, PR
 * link, read issue / latest event) with the integration's own credentials, so a
 * workflow needs no http_call + python glue and never holds a Sentry token.
 */

import React from "react";
import { clsx } from "clsx";
import type { EditableNodeConfig } from "@/lib/types";
import { sentryConnected, useSentryHealth } from "./SentryIntegration";

const inputCls =
  "w-full px-2.5 py-1.5 rounded-md bg-slate-800 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-hidden focus:border-slate-500 transition-colors";

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <div className="flex items-baseline gap-1.5">
        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{label}</label>
        {hint && <span className="text-[9px] text-slate-600 normal-case">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

export const SENTRY_TRIGGER_ACTIONS: Array<{ value: string; label: string; hint: string }> = [
  { value: "created",    label: "New issue",       hint: "issue.created" },
  { value: "unresolved", label: "Regression",      hint: "issue.unresolved — a resolved issue came back" },
  { value: "triggered",  label: "Alert rule",      hint: "event_alert.triggered — an alert rule sends to the integration" },
  { value: "assigned",   label: "Assigned",        hint: "issue.assigned" },
  { value: "resolved",   label: "Resolved",        hint: "issue.resolved" },
  { value: "ignored",    label: "Archived",        hint: "issue.ignored / archived" },
];

export const SENTRY_LEVELS = ["fatal", "error", "warning", "info", "debug"] as const;

export const SENTRY_OPERATIONS: Array<{ value: string; label: string }> = [
  { value: "link_pr",          label: "Link PR (comment + optional status)" },
  { value: "update_status",    label: "Change status" },
  { value: "comment",          label: "Comment" },
  { value: "assign",           label: "Assign" },
  { value: "get_issue",        label: "Read issue" },
  { value: "get_latest_event", label: "Read latest event (stack trace)" },
];

export const SENTRY_STATUSES: Array<{ value: string; label: string }> = [
  { value: "resolved",              label: "Resolved" },
  { value: "resolvedInNextRelease", label: "Resolved in next release" },
  { value: "unresolved",            label: "Unresolved" },
  { value: "ignored",               label: "Ignored / archived" },
];

function splitList(text: string): string[] | undefined {
  const items = text.split(",").map((s) => s.trim()).filter(Boolean);
  return items.length ? items : undefined;
}

function NotConnectedNote() {
  const health = useSentryHealth();
  if (health === null || sentryConnected(health)) return null;
  return (
    <div role="note" className="rounded-md bg-amber-950/40 border border-amber-900/40 px-3 py-2 text-[11px] text-amber-300">
      Sentry is not configured on this backend: this step will not fire / will fail until an admin connects
      Sentry (Administration → Integrations → Sentry).
    </div>
  );
}

export function SentryTriggerFields({ config, readonly, onChange }: {
  config: EditableNodeConfig;
  readonly?: boolean;
  onChange: (patch: Partial<EditableNodeConfig>) => void;
}) {
  const actions = config.sentry_actions?.length ? config.sentry_actions : ["created"];
  const levels = config.sentry_levels ?? [];
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  return (
    <>
      <NotConnectedNote />
      <div className="rounded-md bg-violet-950/40 border border-violet-900/40 px-3 py-2 text-[11px] text-violet-200 leading-relaxed">
        Fires on webhooks of the Sentry integration (<span className="font-mono">POST /api/v1/sentry/webhook</span>,
        signed with its client secret). Later steps read <span className="font-mono">{`{${config.output_key || "sentry_issue"}.issue_id}`}</span>,
        {" "}<span className="font-mono">.short_id</span>, <span className="font-mono">.title</span>, <span className="font-mono">.culprit</span>,
        {" "}<span className="font-mono">.level</span>, <span className="font-mono">.project</span>, <span className="font-mono">.permalink</span>.
      </div>
      <Field label="Fires on">
        <div className="space-y-1">
          {SENTRY_TRIGGER_ACTIONS.map((a) => (
            <label key={a.value} title={a.hint} className="flex items-center gap-2 text-xs text-slate-300">
              <input type="checkbox" disabled={readonly} checked={actions.includes(a.value)}
                onChange={() => {
                  const next = toggle(actions, a.value);
                  onChange({ sentry_actions: next.length ? next : ["created"] });
                }} />
              {a.label}
              <span className="text-[10px] text-slate-600 font-mono">{a.hint.split(" ")[0]}</span>
            </label>
          ))}
        </div>
      </Field>
      <Field label="Projects" hint="Slugs, comma-separated; empty = all. Alert-rule payloads carry the numeric project id.">
        <input key={config.id} type="text" disabled={readonly} defaultValue={(config.sentry_projects ?? []).join(", ")}
          onBlur={(e) => onChange({ sentry_projects: splitList(e.target.value) })}
          placeholder="backend, frontend"
          className={`${inputCls} font-mono`} />
      </Field>
      <Field label="Levels" hint="None checked = all">
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {SENTRY_LEVELS.map((lvl) => (
            <label key={lvl} className="flex items-center gap-1 text-xs text-slate-300">
              <input type="checkbox" disabled={readonly} checked={levels.includes(lvl)}
                onChange={() => {
                  const next = toggle(levels, lvl);
                  onChange({ sentry_levels: next.length ? next : undefined });
                }} />
              {lvl}
            </label>
          ))}
        </div>
      </Field>
      <Field label="Deduplication window" hint="Seconds; one run per issue within it. Blank = backend default (24 h), 0 = off">
        <input type="number" min={0} disabled={readonly} value={config.dedup_window_seconds ?? ""}
          onChange={(e) => onChange({ dedup_window_seconds: e.target.value === "" ? undefined : Math.max(0, Number(e.target.value)) })}
          placeholder="86400"
          className={`${inputCls} font-mono`} />
      </Field>
      <Field label="Output Key" hint="Stores the normalized issue">
        <input type="text" disabled={readonly} value={config.output_key ?? ""}
          onChange={(e) => onChange({ output_key: e.target.value || undefined })}
          placeholder="sentry_issue"
          className={`${inputCls} font-mono`} />
      </Field>
    </>
  );
}

export function SentryActionFields({ config, readonly, onChange }: {
  config: EditableNodeConfig;
  readonly?: boolean;
  onChange: (patch: Partial<EditableNodeConfig>) => void;
}) {
  const op = config.operation || "link_pr";
  const statusOptional = op === "link_pr";
  return (
    <>
      <NotConnectedNote />
      <Field label="Operation">
        <select disabled={readonly} value={op} onChange={(e) => onChange({ operation: e.target.value })} className={inputCls}>
          {SENTRY_OPERATIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </Field>
      <Field label="Issue ID" hint="{key} template; default {sentry_issue.issue_id}">
        <input type="text" disabled={readonly} value={config.issue_id ?? ""}
          onChange={(e) => onChange({ issue_id: e.target.value || undefined })}
          placeholder="{sentry_issue.issue_id}"
          className={`${inputCls} font-mono`} />
      </Field>
      {op === "link_pr" && (
        <Field label="PR URL" hint="{key} template, e.g. from the agent's output">
          <input type="text" disabled={readonly} value={config.pr_url ?? ""}
            onChange={(e) => onChange({ pr_url: e.target.value || undefined })}
            placeholder="{fix.pr_url}"
            className={`${inputCls} font-mono`} />
        </Field>
      )}
      {(op === "update_status" || op === "link_pr") && (
        <Field label={statusOptional ? "Then set status" : "Status"} hint={statusOptional ? "Optional" : undefined}>
          <select disabled={readonly} value={config.sentry_status ?? ""}
            onChange={(e) => onChange({ sentry_status: e.target.value || undefined })}
            className={clsx(inputCls)}>
            {statusOptional ? <option value="">Leave status as is</option> : <option value="" disabled>Choose…</option>}
            {SENTRY_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </Field>
      )}
      {op === "assign" && (
        <Field label="Assignee" hint="username / email, user:<id>, team:<id>; empty unassigns">
          <input type="text" disabled={readonly} value={config.assignee ?? ""}
            onChange={(e) => onChange({ assignee: e.target.value || undefined })}
            placeholder="team:42"
            className={`${inputCls} font-mono`} />
        </Field>
      )}
      {(op === "comment" || op === "link_pr") && (
        <Field label={op === "comment" ? "Comment" : "Comment text"} hint={op === "link_pr" ? "Optional; the PR URL is appended" : "{key} templates resolved from state"}>
          <textarea disabled={readonly} rows={3} value={config.text ?? ""}
            onChange={(e) => onChange({ text: e.target.value || undefined })}
            placeholder={op === "link_pr" ? "Fix proposed by carrier" : "Root cause: {analysis.summary}"}
            className={`${inputCls} font-mono`} />
        </Field>
      )}
      <Field label="Output Key" hint="{ok, operation, issue_id, result}; default the step id">
        <input type="text" disabled={readonly} value={config.output_key ?? ""}
          onChange={(e) => onChange({ output_key: e.target.value || undefined })}
          placeholder={op === "get_latest_event" ? "sentry_event" : ""}
          className={`${inputCls} font-mono`} />
      </Field>
      <label className="flex items-center gap-2 text-xs text-slate-300">
        <input type="checkbox" disabled={readonly} checked={!!config.ignore_errors}
          onChange={(e) => onChange({ ignore_errors: e.target.checked || undefined })} />
        Continue on Sentry errors (store <span className="font-mono">{"{ok: false, error}"}</span>)
      </label>
    </>
  );
}

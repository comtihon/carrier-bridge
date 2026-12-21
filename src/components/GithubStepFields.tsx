"use client";

/**
 * Property-panel fields for a `github` step (one operation on one issue or
 * pull request, with the GitHub App's installation token), and a read-only
 * view for any other step type the editor has no fields for.
 *
 * Both edit `EditableNodeConfig.passthrough`: the step's fields as the backend
 * stores them, so a field this form does not know still round-trips.
 */

import React from "react";
import { GITHUB_OPERATIONS } from "@/lib/passthroughStep";

const inputCls =
  "w-full px-2.5 py-1.5 rounded-md bg-slate-800 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-slate-500 transition-colors disabled:opacity-60 disabled:cursor-not-allowed";

function Field({ label, hint, htmlFor, children }: { label: string; hint?: string; htmlFor: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <div className="flex items-baseline gap-1.5">
        <label htmlFor={htmlFor} className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{label}</label>
        {hint && <span className="text-[9px] text-slate-600 normal-case">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

function str(v: unknown): string {
  if (v === undefined || v === null) return "";
  return Array.isArray(v) ? v.map(String).join(", ") : String(v);
}

export function GithubStepFields({ value, onChange, readonly }: {
  value: Record<string, unknown>;
  onChange: (next: Record<string, unknown>) => void;
  readonly?: boolean;
}) {
  const operation = str(value.operation) || "get_issue";
  const set = (key: string, v: unknown) => {
    const next = { ...value };
    if (v === undefined || v === "") delete next[key];
    else next[key] = v;
    onChange(next);
  };
  const setNumber = (key: string, text: string) => {
    const n = Number(text);
    set(key, text.trim() === "" || !Number.isFinite(n) ? undefined : n);
  };
  const text = (key: string, label: string, hint?: string, placeholder?: string) => (
    <Field label={label} hint={hint} htmlFor={`github-${key}`}>
      <input id={`github-${key}`} type="text" className={`${inputCls} font-mono`} disabled={readonly}
        placeholder={placeholder} value={str(value[key])} onChange={(e) => set(key, e.target.value)} />
    </Field>
  );
  const number = (key: string, label: string, hint?: string) => (
    <Field label={label} hint={hint} htmlFor={`github-${key}`}>
      <input id={`github-${key}`} type="number" min={0} className={inputCls} disabled={readonly}
        value={str(value[key])} onChange={(e) => setNumber(key, e.target.value)} />
    </Field>
  );
  const usesLabels = operation === "add_labels" || operation === "remove_labels";

  return (
    <div className="space-y-3" data-testid="github-step-fields">
      <Field label="Operation" htmlFor="github-operation">
        <select id="github-operation" className={inputCls} disabled={readonly} value={operation}
          onChange={(e) => set("operation", e.target.value)}>
          {GITHUB_OPERATIONS.map((op) => <option key={op} value={op}>{op}</option>)}
          {!(GITHUB_OPERATIONS as readonly string[]).includes(operation) && <option value={operation}>{operation}</option>}
        </select>
      </Field>
      {text("repo", "Repository", "owner/name; empty = the trigger event's", "{github_event.repo}")}
      {text("number", "Issue / PR number", "empty = the trigger event's", "{github_event.pr_number}")}
      {text("installation_id", "Installation id", "empty = the event's or the repository's")}
      {operation === "comment" && (
        <Field label="Text" hint="{key} placeholders read workflow state" htmlFor="github-text">
          <textarea id="github-text" rows={4} className={`${inputCls} resize-y`} disabled={readonly}
            value={str(value.text)} onChange={(e) => set("text", e.target.value)} />
        </Field>
      )}
      {usesLabels && (
        <Field label="Labels" hint="comma-separated" htmlFor="github-labels">
          <input id="github-labels" type="text" className={inputCls} disabled={readonly}
            value={str(value.labels)}
            // The backend takes a list or a comma-separated string; the text is saved as typed.
            onChange={(e) => set("labels", e.target.value)} />
        </Field>
      )}
      {operation === "merge" && (
        <>
          {number("wait_seconds", "Wait for checks (s)", "default 1800, max 7200")}
          {number("poll_seconds", "Poll every (s)")}
          {text("merge_method", "Merge method", "merge | squash | rebase; empty = the policy's")}
        </>
      )}
      {text("output_key", "Output key", "empty = the step id")}
      <label className="flex items-center gap-2 text-xs text-slate-300">
        <input type="checkbox" className="accent-amber-500" disabled={readonly} checked={value.ignore_errors === true}
          onChange={(e) => set("ignore_errors", e.target.checked ? true : undefined)} />
        Continue on a GitHub error (store {"{ok: false, error}"})
      </label>
    </div>
  );
}

/** Settings of a step type the editor has no fields for: shown as stored, kept on save. */
export function PassthroughStepFields({ value }: { value: Record<string, unknown> }) {
  const entries = Object.entries(value);
  if (!entries.length) return null;
  return (
    <div className="space-y-1" data-testid="passthrough-step-fields">
      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Settings</p>
      <p className="text-[10px] text-slate-500">Not editable here; kept as they are when the workflow is saved. Edit them in YAML mode.</p>
      <pre className="text-[10px] font-mono text-slate-300 bg-slate-800/60 border border-slate-700 rounded-md p-2 overflow-x-auto whitespace-pre-wrap">
        {JSON.stringify(value, null, 2)}
      </pre>
    </div>
  );
}

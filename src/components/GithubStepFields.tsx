"use client";

/**
 * Property-panel fields for a `github` step (one operation on one issue or
 * pull request, as the main GitHub App or an additional one), and a read-only
 * view for any other step type the editor has no fields for.
 *
 * Both edit `EditableNodeConfig.passthrough`: the step's fields as the backend
 * stores them, so a field this form does not know still round-trips.
 */

import React from "react";
import { GITHUB_OPERATIONS } from "@/lib/passthroughStep";
import { githubStepFields, githubStepProblems, withOperation } from "@/lib/githubStep";
import { LinesField } from "./dynamic/DynamicConfigForm";
import { GithubAllowField } from "./GithubAllowField";
import { GithubAppSelect } from "./GithubAppSelect";
import { Field, inputCls } from "./githubFieldParts";

function str(v: unknown): string {
  if (v === undefined || v === null) return "";
  if (Array.isArray(v)) return v.map(String).join(", ");
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}

/** A number field may hold a `{key}` template, which a number input would not show. */
function isTemplate(v: unknown): boolean {
  return typeof v === "string" && v.trim() !== "" && !Number.isFinite(Number(v));
}

export function GithubStepFields({ stepId, value, onChange, readonly }: {
  stepId?: string;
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
    if (text.trim() === "") set(key, undefined);
    else set(key, isTemplate(text) ? text : Number(text));
  };
  const fields = githubStepFields(operation);
  const problems = readonly ? [] : githubStepProblems(value);
  const text = (key: string, label: string, hint?: string, placeholder?: string) => (
    <Field label={label} hint={hint} htmlFor={`github-${key}`}>
      <input id={`github-${key}`} type="text" className={`${inputCls} font-mono`}
        // Written out in YAML as an object: shown, but text would replace it.
        disabled={readonly || (typeof value[key] === "object" && value[key] !== null)}
        placeholder={placeholder} value={str(value[key])} onChange={(e) => set(key, e.target.value)} />
    </Field>
  );
  const number = (key: string, label: string, hint?: string) => (
    <Field label={label} hint={hint} htmlFor={`github-${key}`}>
      <input id={`github-${key}`} type={isTemplate(value[key]) ? "text" : "number"} min={0} className={inputCls} disabled={readonly}
        value={str(value[key])} onChange={(e) => setNumber(key, e.target.value)} />
    </Field>
  );
  const flag = (key: string, label: React.ReactNode) => (
    <label className="flex items-center gap-2 text-xs text-slate-300">
      <input type="checkbox" className="accent-amber-500" disabled={readonly} checked={value[key] === true || value[key] === "true"}
        onChange={(e) => set(key, e.target.checked ? true : undefined)} />
      <span>{label}</span>
    </label>
  );

  return (
    <div className="space-y-3" data-testid="github-step-fields">
      {problems.length > 0 && (
        <div className="rounded-lg border border-amber-700/60 bg-amber-950/30 px-3 py-2 text-xs text-amber-200 space-y-0.5" role="alert">
          {problems.map((p) => <div key={p}>• {p}</div>)}
        </div>
      )}
      <Field label="Operation" htmlFor="github-operation">
        <select id="github-operation" className={inputCls} disabled={readonly} value={operation}
          onChange={(e) => onChange(withOperation(value, e.target.value))}>
          {GITHUB_OPERATIONS.map((op) => <option key={op} value={op}>{op}</option>)}
          {!(GITHUB_OPERATIONS as readonly string[]).includes(operation) && <option value={operation}>{operation}</option>}
        </select>
      </Field>
      {text("repo", "Repository", "owner/name; empty = the trigger event's", "{github_event.repo}")}
      {text("number", "Issue / PR number", "empty = the trigger event's", "{github_event.pr_number}")}
      {text("installation_id", "Installation id", "empty = the event's or the repository's")}
      {fields.app && (
        <GithubAppSelect id="github-app" label="GitHub App" none="Main App" hint="who writes; its name in Administration → GitHub"
          value={str(value.app)} disabled={readonly} onChange={(name) => set("app", name)} />
      )}
      {fields.fallbackApp && (
        <GithubAppSelect id="github-fallback_app" label="Fallback App" none="None"
          hint="used only when the main App is refused because of workflow files"
          value={str(value.fallback_app)} disabled={readonly} onChange={(name) => set("fallback_app", name)} />
      )}
      {fields.text && (
        <Field label="Text" hint="{key} placeholders read workflow state" htmlFor="github-text">
          <textarea id="github-text" rows={4} className={`${inputCls} resize-y`} disabled={readonly}
            value={str(value.text)} onChange={(e) => set("text", e.target.value)} />
        </Field>
      )}
      {fields.labels && (
        <Field label="Labels" hint="comma-separated" htmlFor="github-labels">
          <input id="github-labels" type="text" className={inputCls} disabled={readonly}
            value={str(value.labels)}
            // The backend takes a list or a comma-separated string; the text is saved as typed.
            onChange={(e) => set("labels", e.target.value)} />
        </Field>
      )}
      {fields.wait && (
        <>
          {number("wait_seconds", fields.wait.label, `default ${fields.wait.seconds}, max 7200`)}
          {number("poll_seconds", "Poll every (s)", `default ${fields.wait.poll}`)}
        </>
      )}
      {fields.mergeMethod && text("merge_method", "Merge method", "merge | squash | rebase; empty = the policy's")}
      {fields.readiness && (
        <>
          {flag("wait_for_checks", "Wait until all checks are done")}
          {text("expected_head_sha", "Expected head commit", "optional; another head is not mergeable", "{sync.result.head_sha}")}
        </>
      )}
      {fields.change && (
        <>
          {text("change", "Proposed change", "the proposed_change of a dynamic step", "{work.proposed_change}")}
          {fields.checked && text("checked", "Check result", "the result of the check_change step", "{check.result}")}
          <Field label="Paths" hint="required; one glob per line" htmlFor="github-paths">
            <LinesField id="github-paths" label="Paths" disabled={readonly} placeholder=".github/workflows/*.yml"
              value={Array.isArray(value.paths) ? value.paths.map(String).join("\n") : str(value.paths)}
              parse={(typed) => {
                const paths = typed.split("\n").map((line) => line.trim()).filter(Boolean);
                set("paths", paths.length ? paths : undefined);
              }} />
          </Field>
          <GithubAllowField value={value.allow} disabled={readonly} onChange={(allow) => set("allow", allow)} />
        </>
      )}
      {text("output_key", "Output key", "empty = the step id", stepId)}
      {flag("ignore_errors", <>Continue on a GitHub error (store {"{ok: false, error}"})</>)}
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

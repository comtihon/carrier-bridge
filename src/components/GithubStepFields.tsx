"use client";

/**
 * Property-panel fields for a `github` step (one operation on one issue or
 * pull request, as the main GitHub App or an additional one), and a read-only
 * view for any other step type the editor has no fields for.
 *
 * Both edit `EditableNodeConfig.passthrough`: the step's fields as the backend
 * stores them, so a field this form does not know still round-trips.
 */

import { GITHUB_OPERATIONS } from "@/lib/passthroughStep";
import { githubStepFields, githubStepProblems, REVIEW_VERDICTS, withOperation } from "@/lib/githubStep";
import { LinesField } from "./dynamic/DynamicConfigForm";
import { GithubAllowField } from "./GithubAllowField";
import { GithubAppSelect } from "./GithubAppSelect";
import { Field, inputCls, StepProblems, stepInputs, str } from "./githubFieldParts";

export function GithubStepFields({ stepId, value, onChange, readonly }: {
  stepId?: string;
  value: Record<string, unknown>;
  onChange: (next: Record<string, unknown>) => void;
  readonly?: boolean;
}) {
  const operation = str(value.operation) || "get_issue";
  const { set, text, longText, number, flag } = stepInputs("github", value, onChange, readonly);
  const fields = githubStepFields(operation);
  const problems = readonly ? [] : githubStepProblems(value);
  const verdict = str(value.verdict);

  return (
    <div className="space-y-3" data-testid="github-step-fields">
      <StepProblems problems={problems} />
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
        <GithubAppSelect id="github-app" label="GitHub App" none="Main App" hint="who writes; its name in Administration → Integrations → GitHub"
          value={str(value.app)} disabled={readonly} onChange={(name) => set("app", name)} />
      )}
      {fields.fallbackApp && (
        <GithubAppSelect id="github-fallback_app" label="Fallback App" none="None"
          hint="used only when the main App is refused because of workflow files"
          value={str(value.fallback_app)} disabled={readonly} onChange={(name) => set("fallback_app", name)} />
      )}
      {fields.review && (
        <Field label="Verdict" hint="required; fixed, not a template" htmlFor="github-verdict">
          <select id="github-verdict" className={inputCls} disabled={readonly} value={verdict} onChange={(e) => set("verdict", e.target.value)}>
            <option value="">Choose…</option>
            {REVIEW_VERDICTS.map((v) => <option key={v} value={v}>{v}</option>)}
            {verdict && !(REVIEW_VERDICTS as readonly string[]).includes(verdict) && <option value={verdict}>{verdict}</option>}
          </select>
        </Field>
      )}
      {fields.text && longText("text", "Text", "{key} placeholders read workflow state")}
      {fields.review && (verdict === "comment" || value.approve_when_ready !== undefined) && longText("approve_when_ready", "Approve when ready",
        "optional; carrier approves this commit with this text once its checks are green and it can be merged")}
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
      {fields.waitForChecks && flag("wait_for_checks", "Wait until all checks are done")}
      {fields.allReviews && flag("all", "Take back all approvals of carrier, also those for the current commit")}
      {fields.expectedHead && text("expected_head_sha", "Expected head commit",
        fields.expectedHead === "required" ? "required; the commit that was reviewed" : "optional; another head is not mergeable",
        fields.expectedHead === "required" ? "{look.result.head_sha}" : "{sync.result.head_sha}")}
      {fields.expectedBase && text("expected_base_branch", "Expected base branch",
        fields.expectedBase === "required" ? "required; the base branch it was reviewed for"
          : fields.allReviews ? "optional; with another one now, all approvals are taken back" : "optional; another base branch is not mergeable",
        "{look.result.base_branch}")}
      {fields.change && (
        <>
          {text("change", "Proposed change", "the proposed_change of an auto-workflow step", "{work.proposed_change}")}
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

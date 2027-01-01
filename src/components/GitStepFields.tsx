"use client";

/**
 * Property-panel fields for a `git` step: it reads a pull request once, without
 * an agent, and stores texts for the prompts of later ones. Edits
 * `EditableNodeConfig.passthrough`, so a field this form does not know stays.
 */

import { GIT_OPERATIONS, GIT_OUTPUTS, gitStepProblems, skipList, withSkipList } from "@/lib/gitStep";
import { LinesField } from "./dynamic/DynamicConfigForm";
import { GithubAppSelect } from "./GithubAppSelect";
import { Field, inputCls, StepProblems, stepInputs, str } from "./githubFieldParts";

export function GitStepFields({ stepId, value, onChange, readonly }: {
  stepId: string;
  value: Record<string, unknown>;
  onChange: (next: Record<string, unknown>) => void;
  readonly?: boolean;
}) {
  const operation = str(value.operation) || "read_change";
  const { set, text, number, flag } = stepInputs("git", value, onChange, readonly);
  const key = str(value.output_key).trim() || stepId;
  const patterns = (list: "add" | "remove", label: string, hint: string, placeholder: string) => (
    <Field label={label} hint={hint} htmlFor={`git-skip-${list}`}>
      <LinesField id={`git-skip-${list}`} label={label} disabled={readonly} placeholder={placeholder}
        value={skipList(value, list).join("\n")}
        parse={(typed) => set("skip_diffs", withSkipList(value, list, typed.split("\n").map((line) => line.trim()).filter(Boolean)))} />
    </Field>
  );

  return (
    <div className="space-y-3" data-testid="git-step-fields">
      <p className="text-[10px] text-slate-500 leading-relaxed">
        Reads a pull request once, without a model, so that the agents of later steps get it in their prompt. It changes nothing.
      </p>
      <StepProblems problems={readonly ? [] : gitStepProblems(value)} />
      <Field label="Operation" htmlFor="git-operation">
        <select id="git-operation" className={inputCls} disabled={readonly} value={operation} onChange={(e) => set("operation", e.target.value)}>
          {GIT_OPERATIONS.map((op) => <option key={op} value={op}>{op}</option>)}
          {!(GIT_OPERATIONS as readonly string[]).includes(operation) && <option value={operation}>{operation}</option>}
        </select>
      </Field>
      {text("repo", "Repository", "owner/name; empty = the trigger event's", "{github_event.repo}")}
      {text("number", "PR number", "empty = the trigger event's", "{github_event.pr_number}")}
      {text("expected_head_sha", "Expected head commit", "optional; with another head the status is outdated", "{look.result.head_sha}")}
      {text("expected_base_branch", "Expected base branch", "optional; with another base branch the status is outdated", "{look.result.base_branch}")}
      {number("max_chars", "Characters of each text", "default 100000, 5000 to 500000")}
      {patterns("add", "Leave out diffs of", "one file pattern per line; besides lock, vendored and generated files", "docs/api/**")}
      {patterns("remove", "Always show diffs of", "one file pattern per line; wins over what is left out", "*.pb.go")}
      <GithubAppSelect id="git-app" label="Reviews by" none="Main App" hint="the GitHub App whose reviews count as carrier's"
        without="the step fails" value={str(value.app)} disabled={readonly} onChange={(name) => set("app", name)} />
      {number("wait_seconds", "Wait for an answer (s)", "default 300, max 7200")}
      {number("poll_seconds", "Poll every (s)", "default 15")}
      {text("output_key", "Output key", "empty = the step id", stepId)}
      {flag("ignore_errors", <>Continue on an error (store {"{ok: false, error}"})</>)}
      <details>
        <summary className="cursor-pointer text-[10px] font-bold text-slate-400 uppercase tracking-wider">What later steps can read</summary>
        <dl className="mt-1.5 space-y-1 text-[10px] leading-relaxed">
          {GIT_OUTPUTS.map(({ path, label }) => (
            <div key={path}>
              <dt className="font-mono text-slate-300 break-all">{`{${key}.${path}}`}</dt>
              <dd className="text-slate-500">{label}</dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  );
}

"use client";

/** Property-panel fields for a `github_trigger` step; edits its `passthrough` as `GithubStepFields` does. */

import { Field, inputCls } from "./githubFieldParts";
import { PassthroughStepFields } from "./GithubStepFields";

export function GithubTriggerFields({ value, onChange, readonly }: {
  value: Record<string, unknown>;
  onChange: (next: Record<string, unknown>) => void;
  readonly?: boolean;
}) {
  const { output_key: outputKey, skip_if_pr_closed: skipClosed, ...others } = value;
  const set = (key: string, v: unknown) => {
    const next = { ...value };
    if (v === undefined || v === "") delete next[key];
    else next[key] = v;
    onChange(next);
  };
  return (
    <div className="space-y-3" data-testid="github-trigger-fields">
      <p className="text-[10px] text-slate-500">
        Runs start by a rule in Administration → Integrations → GitHub that names this workflow. The event is published under the output key.
      </p>
      <Field label="Output key" hint="empty = github_event" htmlFor="github-trigger-output_key">
        <input id="github-trigger-output_key" type="text" className={`${inputCls} font-mono`} disabled={readonly}
          placeholder="github_event" value={typeof outputKey === "string" ? outputKey : ""}
          onChange={(e) => set("output_key", e.target.value)} />
      </Field>
      <label className="flex items-center gap-2 text-xs text-slate-300">
        <input type="checkbox" className="accent-amber-500" disabled={readonly} checked={skipClosed !== false}
          onChange={(e) => set("skip_if_pr_closed", e.target.checked ? undefined : false)} />
        <span>Cancel the run if the pull request was closed meanwhile</span>
      </label>
      <PassthroughStepFields value={others} />
    </div>
  );
}

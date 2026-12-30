"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Loader2, Plus, Save, Trash2 } from "lucide-react";
import { isApiStatus, saveGitHubPolicy } from "@/lib/api";
import { newRule, policyProblem, ruleSummary } from "@/lib/githubIntegration";
import {
  addedRule, fromDraft, rebaseDraft, ruleOf, samePolicy, toDraft,
  type PolicyDraft, type RuleDraft, type RuleListField,
} from "@/lib/githubPolicyDraft";
import { QUEUE_MODES, queueProblem } from "@/lib/githubMergeQueue";
import type { GitHubAutoMergePolicy, GitHubPolicyView, GitHubRule } from "@/lib/types";
import { useGitHubPolicy } from "@/hooks/useGitHubIntegration";
import { dsFieldCls, dsFieldMonoCls } from "../fieldStyles";
import { ErrorLine, Field, formatWhen } from "./IntegrationSettingsParts";
import { useUnsavedFlag } from "../shell/unsavedChanges";

const LIST_FIELDS: { field: RuleListField; label: string; placeholder: string }[] = [
  { field: "events", label: "Events", placeholder: "check_run, check_suite, pull_request, push, dependabot_alert" },
  { field: "conclusions", label: "Conclusions", placeholder: "success, failure, timed_out, cancelled" },
  { field: "branches", label: "Branches", placeholder: "staging (a pull request's base branch; globs allowed)" },
  { field: "authors", label: "Authors", placeholder: "dependabot[bot], carrier-bot[bot]" },
  { field: "update_types", label: "Update types", placeholder: "patch, minor, major" },
  { field: "repos", label: "Repositories", placeholder: "acme/api, acme/* (empty: every connected repository)" },
  { field: "actions", label: "Event actions", placeholder: "opened, synchronize (empty: any)" },
];

const reloadCls = "px-2.5 py-1 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-200 text-xs disabled:opacity-40";

/**
 * The routing policy: rules checked in order (the first enabled match decides)
 * and the guards of the built-in auto-merge. Stored apart from the App
 * credentials, so reverting those keeps the rules.
 */
export function GitHubRulesEditor() {
  const { policy, error: loadError, isLoading, mutate } = useGitHubPolicy();
  // Unsaved edits and the policy they were made from; a reload does not replace them.
  const [edits, setEdits] = useState<{ base: GitHubPolicyView; draft: PolicyDraft } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [clashes, setClashes] = useState<string[]>([]);
  useUnsavedFlag(edits !== null);

  if (isLoading || (!policy && !loadError)) return <p className="text-[11px] text-slate-500">Loading rules…</p>;
  const loadProblem = loadError ? (loadError instanceof Error ? loadError.message : "Could not load the routing rules") : null;
  if (!policy) return <ErrorLine error={loadProblem} />;

  const dirty = edits !== null;
  const { base, draft } = edits ?? { base: policy, draft: toDraft(policy) };
  const change = (next: PolicyDraft) => { setEdits({ base, draft: next }); setNotice(null); };
  const setRule = (i: number, patch: Partial<RuleDraft>) =>
    change({ ...draft, rules: draft.rules.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const move = (i: number, by: number) => {
    const rules = [...draft.rules];
    const [rule] = rules.splice(i, 1);
    rules.splice(i + by, 0, rule);
    change({ ...draft, rules });
  };

  // An older backend would not store them, nor say so.
  const newer = base.revision !== undefined;
  const candidate = fromDraft(draft, base);
  const problem = policyProblem(candidate) ?? queueProblem(draft.queue);
  // While saving, the answer of the save is what is newer.
  const stale = dirty && !saving && !samePolicy(policy, base);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const stored = await saveGitHubPolicy(candidate);
      await mutate(stored, { revalidate: false });
      setEdits(null);
      setClashes([]);
      const lost = (candidate.merge_queue?.mode ?? "off") !== "off" && !stored.merge_queue;
      setNotice(lost ? null : "Rules saved.");
      if (lost) setError("The rules are saved, but not the merge queue: this version of carrier does not know it.");
    } catch (err) {
      if (isApiStatus(err, 409)) {
        const current = await mutate();
        // The notice about newer rules says it, and what to do.
        if (current && !samePolicy(current, base)) return;
      }
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  function reload(current: GitHubPolicyView, keepEdits: boolean) {
    const merged = keepEdits ? rebaseDraft(toDraft(base), draft, toDraft(current)) : null;
    setEdits(merged && { base: current, draft: merged.draft });
    setClashes(merged?.clashes ?? []);
    setError(null);
  }

  const updated = formatWhen(policy.updated_at);
  return (
    <section className="space-y-3" aria-label="Routing rules">
      <div className="flex items-center gap-2">
        <span className="text-xs font-semibold text-white">Routing rules</span>
        {updated && <span className="text-[10px] text-slate-500">Last changed {updated}{policy.updated_by ? ` by ${policy.updated_by}` : ""}</span>}
      </div>
      <p className="text-[11px] text-slate-400">
        Checked in order for every GitHub event; the first enabled rule that matches decides. Empty filters match
        anything. A workflow started by a rule reads the event through a <span className="font-mono">github_trigger</span> step
        ({"{github_event.pr_url}"}, {"{github_event.conclusion}"}, …).
      </p>

      <fieldset disabled={saving} className="space-y-3 min-w-0">
        {draft.rules.length === 0 && <p className="text-[11px] text-slate-500">No rules: events are received but nothing happens.</p>}
        {draft.rules.map((rule, i) => (
          <RuleCard key={rule.key} rule={rule} index={i} count={draft.rules.length}
            canRestart={newer}
          onChange={(patch) => setRule(i, patch)}
            onMove={(by) => move(i, by)}
            onRemove={() => change({ ...draft, rules: draft.rules.filter((_, j) => j !== i) })} />
        ))}
        <button onClick={() => change({ ...draft, rules: [...draft.rules, addedRule(newRule(candidate.rules))] })}
          className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-300 text-xs">
          <Plus className="w-3.5 h-3.5" />Add rule
        </button>

        <div className="space-y-2 border border-slate-800 rounded-lg p-3">
          <span className="text-xs font-semibold text-white">Auto-merge guards</span>
          <p className="text-[10px] text-slate-500">
            Auto-merge merges only when all hold on the pull request as GitHub reports it: open and not a draft, base branch
            and author allowed, a patch or minor update, every check green. Never into main or master.
          </p>
          <Field label="Allowed base branches" hint="Exact names, e.g. staging. Empty: auto-merge never merges.">
            <input aria-label="Allowed base branches" className={dsFieldMonoCls} value={draft.autoMerge.base_branches}
              onChange={(e) => change({ ...draft, autoMerge: { ...draft.autoMerge, base_branches: e.target.value } })} />
          </Field>
          <Field label="Allowed authors">
            <input aria-label="Allowed authors" className={dsFieldMonoCls} value={draft.autoMerge.authors}
              onChange={(e) => change({ ...draft, autoMerge: { ...draft.autoMerge, authors: e.target.value } })} />
          </Field>
          <Field label="Allowed update types" hint="patch and/or minor; major is never auto-merged.">
            <input aria-label="Allowed update types" className={dsFieldMonoCls} value={draft.autoMerge.update_types}
              onChange={(e) => change({ ...draft, autoMerge: { ...draft.autoMerge, update_types: e.target.value } })} />
          </Field>
          <Field label="Merge method">
            <select aria-label="Merge method" className={dsFieldCls} value={draft.autoMerge.merge_method}
              onChange={(e) => change({ ...draft, autoMerge: { ...draft.autoMerge, merge_method: e.target.value as GitHubAutoMergePolicy["merge_method"] } })}>
              <option value="squash">squash</option>
              <option value="merge">merge</option>
              <option value="rebase">rebase</option>
            </select>
          </Field>
          <Field label="Dependabot groups" hint="One group=type per line, for groups limited in dependabot.yml (e.g. minor-and-patch=minor). Other updates are typed from Dependabot's commit metadata or the title; anything unclear counts as major.">
            <textarea aria-label="Dependabot groups" rows={2} className={dsFieldMonoCls} value={draft.groups}
              onChange={(e) => change({ ...draft, groups: e.target.value })} />
          </Field>
        </div>

        {newer && (
          <div className="space-y-2 border border-slate-800 rounded-lg p-3">
            <span className="text-xs font-semibold text-white">Merge queue</span>
            <p className="text-[10px] text-slate-500">
              Which dependency update carrier merges next, one at a time in each repository named here. In a dry run it
              merges nothing: the workflow <span className="font-mono">github-merge-queue</span> reports every 30 minutes
              what it would do and why.
            </p>
            <Field label="Mode">
              <select aria-label="Merge queue mode" className={dsFieldCls} value={draft.queue.mode}
                onChange={(e) => change({ ...draft, queue: { ...draft.queue, mode: e.target.value } })}>
                {/* A newer backend may know more. */}
                {[...new Set([...Object.keys(QUEUE_MODES), draft.queue.mode])].map((mode) => (
                  <option key={mode} value={mode}>{QUEUE_MODES[mode] ?? mode}</option>
                ))}
              </select>
            </Field>
            <Field label="Repositories" hint="YAML; comments are not kept. Each repository is named, no patterns. base is staging unless you say otherwise, never main or master; required_app is google-cloud-build unless you say otherwise.">
              <textarea aria-label="Merge queue repositories" rows={8} className={dsFieldMonoCls} value={draft.queue.yaml}
                placeholder={"repositories:\n  - repository: acme/api\n    required_checks: [api-ci]"}
                onChange={(e) => change({ ...draft, queue: { ...draft.queue, yaml: e.target.value } })} />
            </Field>
          </div>
        )}

        {(newer || draft.research !== "") && (
          <Field label="Public repositories where reviews may use internal documents"
            hint="owner/name, globs allowed. Everybody can read what a review says there, so tickets and internal documents are used only in private repositories unless you name one here.">
            <input aria-label="Public repositories where reviews may use internal documents" className={dsFieldMonoCls}
              placeholder="acme/website (empty: none)" value={draft.research}
              onChange={(e) => change({ ...draft, research: e.target.value })} />
          </Field>
        )}
        {(newer || draft.lookup !== "") && (
          <Field label="Repositories where agents may look up how things run"
            hint="owner/name, no patterns, e.g. the one with your infrastructure. An agent with the role repository-researcher reads them when coder or reviewer ask, only for branches of private repositories of the same owner. Do not name one that holds secrets.">
            <input aria-label="Repositories where agents may look up how things run" className={dsFieldMonoCls}
              placeholder="acme/infrastructure (empty: none)" value={draft.lookup}
              onChange={(e) => change({ ...draft, lookup: e.target.value })} />
          </Field>
        )}
      </fieldset>

      {stale && (
        <div role="alert" className="space-y-2 rounded-lg border border-amber-700/60 bg-amber-950/30 p-3 text-[11px] text-amber-200">
          <p>
            The rules changed meanwhile{policy.updated_by ? ` (last by ${policy.updated_by})` : ""}. What you typed is still
            here, but not saved. Load the new rules before you save, so that nothing of them is lost.
          </p>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => reload(policy, true)} className={reloadCls}>Load them and keep my changes</button>
            <button type="button" onClick={() => reload(policy, false)} className={reloadCls}>Load them and discard my changes</button>
          </div>
        </div>
      )}
      {dirty && !stale && clashes.length > 0 && (
        <p role="status" className="text-[11px] text-amber-300">
          Somebody else changed these, too; your version is shown: {clashes.join(", ")}. Check them before you save.
        </p>
      )}
      {policy.editable && (
        <div className="flex items-center gap-2">
          <button onClick={() => void save()} disabled={saving || !dirty || stale || loadProblem !== null || problem !== null}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed">
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}Save rules
          </button>
          {dirty && problem && <span role="status" className="text-[11px] text-amber-400">{problem}</span>}
          {dirty && !problem && <span className="text-[11px] text-amber-400">Unsaved changes</span>}
          {notice && !dirty && <span className="text-[11px] text-emerald-400">{notice}</span>}
        </div>
      )}
      <ErrorLine error={error} />
      {loadProblem && (
        <div className="space-y-1">
          <ErrorLine error={loadProblem} />
          <button type="button" onClick={() => void mutate()} className={reloadCls}>Load the rules again</button>
        </div>
      )}
    </section>
  );
}

function RuleCard({ rule, index, count, canRestart, onChange, onMove, onRemove }: {
  rule: RuleDraft;
  index: number;
  count: number;
  /** The backend knows `restart_on_conflict`. */
  canRestart: boolean;
  onChange: (patch: Partial<RuleDraft>) => void;
  onMove: (by: number) => void;
  onRemove: () => void;
}) {
  const summary = ruleSummary(ruleOf(rule));
  // It counts the runs of a commit, which only these rules do.
  const showsRestart = rule.action === "workflow" && ((canRestart && rule.dedupe === "pr_head") || rule.restart_on_conflict === true);
  const ignored = (rule.restart_on_conflict && rule.restart_ignores_labels) || [];
  return (
    <div className="border border-slate-800 rounded-lg p-3 space-y-2" data-testid={`github-rule-${index}`}>
      <div className="flex items-center gap-2">
        <input type="checkbox" checked={rule.enabled} aria-label={`Enable ${rule.name}`}
          onChange={(e) => onChange({ enabled: e.target.checked })} />
        <input aria-label="Rule name" value={rule.name} onChange={(e) => onChange({ name: e.target.value })}
          className={`${dsFieldCls} w-48! py-1!`} />
        <span className="flex-1 text-[10px] text-slate-500 truncate" title={summary}>{summary}</span>
        <button onClick={() => onMove(-1)} disabled={index === 0} aria-label={`Move ${rule.name} up`}
          className="p-1 rounded-sm hover:bg-slate-800 text-slate-400 disabled:opacity-30"><ArrowUp className="w-3.5 h-3.5" /></button>
        <button onClick={() => onMove(1)} disabled={index === count - 1} aria-label={`Move ${rule.name} down`}
          className="p-1 rounded-sm hover:bg-slate-800 text-slate-400 disabled:opacity-30"><ArrowDown className="w-3.5 h-3.5" /></button>
        <button onClick={onRemove} aria-label={`Delete ${rule.name}`}
          className="p-1 rounded-sm hover:bg-slate-800 text-slate-400 hover:text-red-300"><Trash2 className="w-3.5 h-3.5" /></button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {LIST_FIELDS.map(({ field, label, placeholder }) => (
          <Field key={field} label={label}>
            <input aria-label={`${rule.name} ${label}`} value={rule.lists[field]} placeholder={placeholder}
              onChange={(e) => onChange({ lists: { ...rule.lists, [field]: e.target.value } })}
              className={`${dsFieldMonoCls} py-1!`} />
          </Field>
        ))}
        <Field label="Pull request">
          <select aria-label={`${rule.name} Pull request`} className={`${dsFieldCls} py-1!`}
            value={rule.pull_request === null ? "any" : rule.pull_request ? "yes" : "no"}
            onChange={(e) => onChange({ pull_request: e.target.value === "any" ? null : e.target.value === "yes" })}>
            <option value="any">either</option>
            <option value="yes">only pull request events</option>
            <option value="no">only without a pull request</option>
          </select>
        </Field>
      </div>
      <div className="flex items-center gap-2">
        <span className="text-[11px] font-semibold text-slate-300">Then</span>
        <select aria-label={`${rule.name} action`} className={`${dsFieldCls} w-48! py-1!`} value={rule.action}
          onChange={(e) => onChange({ action: e.target.value as GitHubRule["action"] })}>
          <option value="workflow">start a workflow</option>
          <option value="auto_merge">auto-merge the pull request</option>
        </select>
        {rule.action === "workflow" && (
          <input aria-label={`${rule.name} workflow`} placeholder="workflow id" value={rule.workflow_id}
            onChange={(e) => onChange({ workflow_id: e.target.value })} className={`${dsFieldMonoCls} py-1!`} />
        )}
      </div>
      {showsRestart && (
        <label className="flex items-start gap-2 text-[11px] text-slate-300">
          <input type="checkbox" className="mt-0.5" aria-label={`${rule.name} restart on conflict`} checked={rule.restart_on_conflict === true}
            onChange={(e) => onChange({ restart_on_conflict: e.target.checked })} />
          <span>
            Start again when the pull request gets a conflict after its run completed
            {ignored.length > 0 && <span className="text-slate-500"> (also with the label {ignored.join(", ")})</span>}
          </span>
        </label>
      )}
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Loader2, Plus, Save, Trash2 } from "lucide-react";
import { saveGitHubPolicy } from "@/lib/api";
import {
  groupsText, listText, newRule, parseGroups, parseList, policyProblem, ruleSummary,
} from "@/lib/githubIntegration";
import type { GitHubAutoMergePolicy, GitHubPolicy, GitHubRule } from "@/lib/types";
import { useGitHubPolicy } from "@/hooks/useGitHubIntegration";
import { dsFieldCls, dsFieldMonoCls } from "../fieldStyles";
import { ErrorLine, Field, formatWhen } from "./IntegrationSettingsParts";

/** List filters, edited as comma-separated text and kept as text while typing. */
type ListField = "events" | "actions" | "repos" | "branches" | "conclusions" | "authors" | "update_types";
type AutoMergeListField = "base_branches" | "authors" | "update_types";

interface RuleDraft extends Omit<GitHubRule, ListField> {
  lists: Record<ListField, string>;
}

interface Draft {
  rules: RuleDraft[];
  autoMerge: Record<AutoMergeListField, string> & { merge_method: GitHubAutoMergePolicy["merge_method"] };
  groups: string;
}

const LIST_FIELDS: { field: ListField; label: string; placeholder: string }[] = [
  { field: "events", label: "Events", placeholder: "check_run, check_suite, pull_request, push, dependabot_alert" },
  { field: "conclusions", label: "Conclusions", placeholder: "success, failure, timed_out, cancelled" },
  { field: "branches", label: "Branches", placeholder: "staging (a pull request's base branch; globs allowed)" },
  { field: "authors", label: "Authors", placeholder: "dependabot[bot], carrier-bot[bot]" },
  { field: "update_types", label: "Update types", placeholder: "patch, minor, major" },
  { field: "repos", label: "Repositories", placeholder: "acme/api, acme/* (empty: every connected repository)" },
  { field: "actions", label: "Event actions", placeholder: "opened, synchronize (empty: any)" },
];

function toDraft(policy: GitHubPolicy): Draft {
  return {
    rules: policy.rules.map((r) => ({
      ...r,
      lists: Object.fromEntries(LIST_FIELDS.map(({ field }) => [field, listText(r[field])])) as Record<ListField, string>,
    })),
    autoMerge: {
      base_branches: listText(policy.auto_merge.base_branches),
      authors: listText(policy.auto_merge.authors),
      update_types: listText(policy.auto_merge.update_types),
      merge_method: policy.auto_merge.merge_method,
    },
    groups: groupsText(policy.dependabot_groups),
  };
}

function fromDraft(draft: Draft): GitHubPolicy {
  return {
    rules: draft.rules.map(({ lists, ...rest }) => ({
      ...rest,
      name: rest.name.trim(),
      workflow_id: rest.action === "workflow" ? rest.workflow_id.trim() : "",
      ...(Object.fromEntries(LIST_FIELDS.map(({ field }) => [field, parseList(lists[field])])) as Record<ListField, string[]>),
    })),
    auto_merge: {
      base_branches: parseList(draft.autoMerge.base_branches),
      authors: parseList(draft.autoMerge.authors),
      update_types: parseList(draft.autoMerge.update_types),
      merge_method: draft.autoMerge.merge_method,
    },
    dependabot_groups: parseGroups(draft.groups),
  };
}

function ruleDraft(rule: GitHubRule): RuleDraft {
  return toDraft({ rules: [rule], auto_merge: { base_branches: [], authors: [], update_types: [], merge_method: "squash" }, dependabot_groups: {} }).rules[0];
}

/**
 * The routing policy: rules checked in order (the first enabled match decides)
 * and the guards of the built-in auto-merge. Stored apart from the App
 * credentials, so reverting those keeps the rules.
 */
export function GitHubRulesEditor() {
  const { policy, error: loadError, isLoading, mutate } = useGitHubPolicy();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (policy) {
      setDraft(toDraft(policy));
      setDirty(false);
    }
  }, [policy]);

  if (isLoading || (!draft && !loadError)) return <p className="text-[11px] text-slate-500">Loading rules…</p>;
  if (loadError || !draft || !policy) {
    return <ErrorLine error={loadError instanceof Error ? loadError.message : "Could not load the routing rules"} />;
  }

  const change = (next: Draft) => { setDraft(next); setDirty(true); setNotice(null); };
  const setRule = (i: number, patch: Partial<RuleDraft>) =>
    change({ ...draft, rules: draft.rules.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const move = (i: number, by: number) => {
    const rules = [...draft.rules];
    const [rule] = rules.splice(i, 1);
    rules.splice(i + by, 0, rule);
    change({ ...draft, rules });
  };

  const candidate = fromDraft(draft);
  const problem = policyProblem(candidate);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await mutate(await saveGitHubPolicy(candidate), { revalidate: false });
      setNotice("Rules saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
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

      {draft.rules.length === 0 && <p className="text-[11px] text-slate-500">No rules: events are received but nothing happens.</p>}
      {draft.rules.map((rule, i) => (
        <RuleCard key={i} rule={rule} index={i} count={draft.rules.length}
          onChange={(patch) => setRule(i, patch)}
          onMove={(by) => move(i, by)}
          onRemove={() => change({ ...draft, rules: draft.rules.filter((_, j) => j !== i) })} />
      ))}
      <button onClick={() => change({ ...draft, rules: [...draft.rules, ruleDraft(newRule(candidate.rules))] })}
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

      {policy.editable && (
        <div className="flex items-center gap-2">
          <button onClick={() => void save()} disabled={saving || !dirty || problem !== null}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed">
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}Save rules
          </button>
          {dirty && problem && <span role="status" className="text-[11px] text-amber-400">{problem}</span>}
          {dirty && !problem && <span className="text-[11px] text-amber-400">Unsaved changes</span>}
          {notice && !dirty && <span className="text-[11px] text-emerald-400">{notice}</span>}
        </div>
      )}
      <ErrorLine error={error} />
    </section>
  );
}

function RuleCard({ rule, index, count, onChange, onMove, onRemove }: {
  rule: RuleDraft;
  index: number;
  count: number;
  onChange: (patch: Partial<RuleDraft>) => void;
  onMove: (by: number) => void;
  onRemove: () => void;
}) {
  const summary = ruleSummary(fromDraft({ rules: [rule], autoMerge: { base_branches: "", authors: "", update_types: "", merge_method: "squash" }, groups: "" }).rules[0]);
  return (
    <div className="border border-slate-800 rounded-lg p-3 space-y-2" data-testid={`github-rule-${index}`}>
      <div className="flex items-center gap-2">
        <input type="checkbox" checked={rule.enabled} aria-label={`Enable ${rule.name}`}
          onChange={(e) => onChange({ enabled: e.target.checked })} />
        <input aria-label="Rule name" value={rule.name} onChange={(e) => onChange({ name: e.target.value })}
          className={`${dsFieldCls} !w-48 !py-1`} />
        <span className="flex-1 text-[10px] text-slate-500 truncate" title={summary}>{summary}</span>
        <button onClick={() => onMove(-1)} disabled={index === 0} aria-label={`Move ${rule.name} up`}
          className="p-1 rounded hover:bg-slate-800 text-slate-400 disabled:opacity-30"><ArrowUp className="w-3.5 h-3.5" /></button>
        <button onClick={() => onMove(1)} disabled={index === count - 1} aria-label={`Move ${rule.name} down`}
          className="p-1 rounded hover:bg-slate-800 text-slate-400 disabled:opacity-30"><ArrowDown className="w-3.5 h-3.5" /></button>
        <button onClick={onRemove} aria-label={`Delete ${rule.name}`}
          className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-red-300"><Trash2 className="w-3.5 h-3.5" /></button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {LIST_FIELDS.map(({ field, label, placeholder }) => (
          <Field key={field} label={label}>
            <input aria-label={`${rule.name} ${label}`} value={rule.lists[field]} placeholder={placeholder}
              onChange={(e) => onChange({ lists: { ...rule.lists, [field]: e.target.value } })}
              className={`${dsFieldMonoCls} !py-1`} />
          </Field>
        ))}
        <Field label="Pull request">
          <select aria-label={`${rule.name} Pull request`} className={`${dsFieldCls} !py-1`}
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
        <select aria-label={`${rule.name} action`} className={`${dsFieldCls} !w-48 !py-1`} value={rule.action}
          onChange={(e) => onChange({ action: e.target.value as GitHubRule["action"] })}>
          <option value="workflow">start a workflow</option>
          <option value="auto_merge">auto-merge the pull request</option>
        </select>
        {rule.action === "workflow" && (
          <input aria-label={`${rule.name} workflow`} placeholder="workflow id" value={rule.workflow_id}
            onChange={(e) => onChange({ workflow_id: e.target.value })} className={`${dsFieldMonoCls} !py-1`} />
        )}
      </div>
    </div>
  );
}

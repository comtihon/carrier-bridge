"use client";

import { useState } from "react";
import { Loader2, Pencil, Plus, Save, Trash2 } from "lucide-react";
import { saveGitHubAppLimits } from "@/lib/api";
import {
  fromLimitsDraft, LIMIT_FIELDS, limitsProblem, limitText, newLimit, toLimitsDraft, type LimitDraft, type LimitsDraft,
} from "@/lib/githubApps";
import type { GitHubApp, GitHubAppLimits } from "@/lib/types";
import { dsFieldMonoCls } from "../fieldStyles";
import { useUnsavedFlag } from "../shell/unsavedChanges";
import { ErrorLine, Field } from "./IntegrationSettingsParts";

type ListName = keyof GitHubAppLimits;

const LISTS: { list: ListName; label: string; hint: string }[] = [
  { list: "deny", label: "Deny", hint: "A write that fits one of these is refused, whatever the allow list says." },
  { list: "allow", label: "Allow", hint: "With entries here, a write has to fit one of them. Empty: everything that is not denied." },
];

/** What an App may be used for: shown, and edited on request. `limits` null: the backend cannot read them. */
export function GitHubAppLimitsEditor({ name, limits, editable, onSaved }: {
  name: string;
  limits: GitHubAppLimits | null;
  editable: boolean;
  onSaved: (app: GitHubApp) => Promise<void>;
}) {
  const [draft, setDraft] = useState<LimitsDraft | null>(null);

  if (draft) {
    return (
      <LimitsForm name={name} initial={limits} draft={draft} onChange={setDraft} onCancel={() => setDraft(null)}
        onSaved={async (app) => { await onSaved(app); setDraft(null); }} />
    );
  }
  const shown = LISTS.filter(({ list }) => limits && limits[list].length > 0);
  return (
    <div className="flex items-start gap-2 text-[11px] text-slate-400">
      <div className="flex-1 min-w-0 space-y-0.5">
        {limits === null && (
          <p className="text-amber-300">Its limits cannot be read, so the App is not used. Set them again and save.</p>
        )}
        {limits !== null && shown.length === 0 && <p>No limits: every workflow may use it wherever it is installed.</p>}
        {limits !== null && shown.map(({ list, label }) => (
          <div key={list}>
            <span className="text-slate-500">{label}</span>
            <ul className="font-mono wrap-break-word">
              {limits[list].map((entry, i) => <li key={i}>{limitText(entry)}</li>)}
            </ul>
          </div>
        ))}
      </div>
      {editable && (
        <button type="button" onClick={() => setDraft(toLimitsDraft(limits))} aria-label={`Edit limits of ${name}`}
          className="flex items-center gap-1 px-1.5 py-0.5 rounded-sm border border-slate-700 hover:bg-slate-800 text-slate-300">
          <Pencil className="w-3 h-3" />Limits
        </button>
      )}
    </div>
  );
}

function LimitsForm({ name, initial, draft, onChange, onCancel, onSaved }: {
  name: string;
  initial: GitHubAppLimits | null;
  draft: LimitsDraft;
  onChange: (draft: LimitsDraft) => void;
  onCancel: () => void;
  onSaved: (app: GitHubApp) => Promise<void>;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const limits = fromLimitsDraft(draft);
  const dirty = JSON.stringify(limits) !== JSON.stringify(initial);
  const problem = limitsProblem(limits);
  useUnsavedFlag(dirty);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await onSaved(await saveGitHubAppLimits(name, limits));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
      setSaving(false);
    }
  }

  return (
    <section aria-label={`Limits of ${name}`} className="space-y-3 border border-slate-800 rounded-lg p-3">
      <p className="text-[11px] text-slate-400 leading-relaxed">
        Checked at every write of the App. An entry is about writes that fit all its fields; an empty field fits
        everything. Separate several values with commas; * and ? are wildcards. The branch is the pull request&apos;s base branch
        on GitHub at that moment, or the branch that gets a commit. Taking back approvals is always allowed.
      </p>
      <fieldset disabled={saving} className="space-y-3 min-w-0">
        {LISTS.map(({ list, label, hint }) => (
          <LimitList key={list} list={list} label={label} hint={hint} entries={draft[list]}
            onChange={(entries) => onChange({ ...draft, [list]: entries })} />
        ))}
      </fieldset>
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => void save()} disabled={saving || !dirty || problem !== null}
          className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed">
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}Save limits
        </button>
        <button type="button" onClick={onCancel} disabled={saving}
          className="px-2.5 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-300 text-xs disabled:opacity-40">
          Cancel
        </button>
        {problem && <span role="status" className="text-[11px] text-amber-400">{problem}</span>}
      </div>
      <ErrorLine error={error} />
    </section>
  );
}

function LimitList({ list, label, hint, entries, onChange }: {
  list: ListName;
  label: string;
  hint: string;
  entries: LimitDraft[];
  onChange: (entries: LimitDraft[]) => void;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <span className="text-xs font-semibold text-white">{label}</span>
        <span className="flex-1 text-[10px] text-slate-500">{hint}</span>
        <button type="button" onClick={() => onChange([...entries, newLimit()])} aria-label={`Add ${list} entry`}
          className="flex items-center gap-1 px-2 py-0.5 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-300 text-[11px]">
          <Plus className="w-3 h-3" />Add entry
        </button>
      </div>
      {entries.map((entry, i) => (
        <div key={entry.key} role="group" aria-label={`${label} entry ${i + 1}`}
          className="flex items-start gap-2 border border-slate-800 rounded-lg p-2">
          <div className="flex-1 min-w-0 space-y-2">
            {LIMIT_FIELDS.map(({ field, label: name, placeholder }) => (
              <Field key={field} label={name}>
                <input aria-label={`${name} of ${list} entry ${i + 1}`} className={dsFieldMonoCls} placeholder={placeholder}
                  value={entry[field]}
                  onChange={(e) => onChange(entries.map((other) => (other.key === entry.key ? { ...other, [field]: e.target.value } : other)))} />
              </Field>
            ))}
          </div>
          <button type="button" onClick={() => onChange(entries.filter((other) => other.key !== entry.key))}
            aria-label={`Remove ${list} entry ${i + 1}`} title="Remove"
            className="p-1 rounded-sm hover:bg-slate-800 text-slate-400 hover:text-slate-100">
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

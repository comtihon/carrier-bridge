"use client";

import { useId, useState } from "react";
import { Loader2 } from "lucide-react";
import {
  previewAutoclean, saveAutocleanSettings,
  type AutocleanPreview, type AutocleanSettings, type CleanMode, type CleanPreviewPart, type CleanRule, type RunCleanRule,
} from "@/lib/autocleanApi";
import { isApiStatus } from "@/lib/api";
import { autocleanProblems, deletesAnything, needsDays, runRuleText } from "@/lib/autoclean";
import { useAutocleanOverview, useAutocleanSettings } from "@/hooks/useAutoclean";
import { ModalShell } from "../IntegrationWorkflows";
import { dsFieldCls } from "../fieldStyles";
import { useUnsavedFlag } from "../shell/unsavedChanges";
import { AutocleanHistory } from "./AutocleanHistory";
import { GeneralSection } from "./GeneralAdmin";
import { formatLastSeen } from "./UsersAdmin";

const messageOf = (err: unknown) => (err instanceof Error ? err.message : "Request failed");
const errorBox = "text-[11px] text-red-400 bg-red-950/30 border border-red-800 rounded-sm px-2 py-1";

/** Administration > General: what carrier deletes by itself. Nothing on a carrier that does not. */
export function AutocleanSection() {
  const { data: stored, error, mutate } = useAutocleanSettings();
  const [outdated, setOutdated] = useState(false);

  /** Of two people who change the rules at once, the second starts again from what the first saved. */
  async function save(value: AutocleanSettings, version: number) {
    setOutdated(false);
    try {
      await mutate(await saveAutocleanSettings(value, version), { revalidate: false });
    } catch (err) {
      if (!isApiStatus(err, 409)) throw err;
      await mutate();
      setOutdated(true);
    }
  }

  if (stored === null || (stored === undefined && !error)) return null;
  return (
    <GeneralSection title="Automatic cleanup"
      description="Deletes scripts, agents and runs nobody needs any more, by the rules you set here. Checked every few hours. Everything is off at first.">
      {error && <p role="alert" className={errorBox}>{(error as Error).message}</p>}
      {outdated && (
        <p role="alert" className={errorBox}>Somebody changed the rules meanwhile, so yours were not saved. These are the current ones.</p>
      )}
      {stored && <AutocleanForm key={stored.version} stored={stored.value} onSave={(value) => save(value, stored.version)} />}
      {stored && <AutocleanHistory />}
    </GeneralSection>
  );
}

function AutocleanForm({ stored, onSave }: { stored: AutocleanSettings; onSave: (value: AutocleanSettings) => Promise<void> }) {
  const [draft, setDraft] = useState(stored);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // What was asked about, with the answer: exactly this is saved.
  const [asked, setAsked] = useState<{ settings: AutocleanSettings; preview: AutocleanPreview } | null>(null);
  const { data: overview } = useAutocleanOverview();
  const dirty = JSON.stringify(draft) !== JSON.stringify(stored);
  useUnsavedFlag(dirty);
  const problems = autocleanProblems(draft);
  const deletes = deletesAnything(draft);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (problems.length > 0) return;
    setBusy(true);
    setError(null);
    try {
      if (deletes) setAsked({ settings: draft, preview: await previewAutoclean(draft) });
      else await onSave(draft);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} aria-label="Automatic cleanup rules" noValidate className="space-y-4 text-xs text-slate-300">
      <ItemRuleFields what="scripts" rule={draft.scripts} onChange={(scripts) => setDraft((d) => ({ ...d, scripts }))} />
      <ItemRuleFields what="agents" rule={draft.agents} onChange={(agents) => setDraft((d) => ({ ...d, agents }))} />
      <p className="text-[11px] text-slate-500">
        Deleted scripts and agents stay in the trash for {overview?.trash_days ?? 30} days and can be restored. Never touched: those that come
        with carrier or from a git repository, and those marked “never clean”.
        {overview?.usage_known === false && (
          <span className="block text-amber-300">
            Carrier has not recorded yet when scripts and agents are used. Until it has, “not used” finds none of them.
          </span>
        )}
      </p>
      <RunRuleFields rule={draft.runs} onChange={(runs) => setDraft((d) => ({ ...d, runs }))} />

      {dirty && problems.length > 0 && (
        <ul className="text-[11px] text-amber-300">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
      )}
      {error && <p role="alert" className={errorBox}>{error}</p>}
      <div className="flex items-center gap-2">
        <button type="submit" disabled={busy || !dirty || problems.length > 0}
          className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold disabled:opacity-40">
          {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />}
          {deletes ? "Preview and save" : "Save"}
        </button>
        {dirty && (
          <button type="button" onClick={() => { setDraft(stored); setError(null); }}
            className="px-3 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800">Reset</button>
        )}
      </div>
      {asked && (
        <PreviewDialog {...asked} trashDays={overview?.trash_days ?? 30} onClose={() => setAsked(null)}
          onConfirm={async () => { await onSave(asked.settings); setAsked(null); }} />
      )}
    </form>
  );
}

const MODES: Record<CleanMode, string> = {
  disabled: "Never delete",
  unused: "Delete when not used for some days",
  unreferenced: "Delete when in no workflow",
  both: "Delete when not used for some days AND in no workflow",
};

function ItemRuleFields({ what, rule, onChange }: { what: "scripts" | "agents"; rule: CleanRule; onChange: (rule: CleanRule) => void }) {
  const modeId = useId();
  const title = what === "scripts" ? "Scripts" : "Agents";
  function setMode(mode: CleanMode) {
    const next = { ...rule, mode };
    // A number that is not on screen must not keep the form from being saved.
    onChange(needsDays(next) || Number.isInteger(rule.days) ? next : { ...next, days: 90 });
  }
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="space-y-1">
        <label htmlFor={modeId} className="block font-semibold">{title}</label>
        <select id={modeId} value={rule.mode} onChange={(e) => setMode(e.target.value as CleanMode)} className={dsFieldCls}>
          {Object.entries(MODES).map(([mode, label]) => <option key={mode} value={mode}>{label}</option>)}
        </select>
      </div>
      {needsDays(rule) && (
        <NumberField label={`Days without use (${what})`} value={rule.days} onChange={(days) => onChange({ ...rule, days })} />
      )}
    </div>
  );
}

/** Holds what is typed; NaN while that is no number. */
function NumberField({ label, value, onChange, disabled, hideLabel }: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  disabled?: boolean;
  hideLabel?: boolean;
}) {
  const id = useId();
  return (
    <div className={hideLabel ? undefined : "space-y-1"}>
      <label htmlFor={id} className={hideLabel ? "sr-only" : "block text-slate-400"}>{label}</label>
      <input id={id} type="number" min={1} step={1} disabled={disabled} value={Number.isNaN(value) ? "" : value}
        onChange={(e) => onChange(e.target.value === "" ? NaN : Number(e.target.value))} className={`${dsFieldCls} w-24!`} />
    </div>
  );
}

function RunRuleFields({ rule, onChange }: { rule: RunCleanRule; onChange: (rule: RunCleanRule) => void }) {
  const set = (patch: Partial<RunCleanRule>) => onChange({ ...rule, ...patch });
  const off = !rule.enabled;
  const text = runRuleText(rule);
  const check = "flex items-center gap-1.5";
  return (
    <fieldset className="space-y-2 rounded-lg border border-slate-800 p-3">
      <legend className="px-1 font-semibold">Runs</legend>
      <label className={check}>
        <input type="checkbox" checked={rule.enabled} onChange={(e) => set({ enabled: e.target.checked })} className="accent-emerald-500" />
        Delete old runs
      </label>
      <p className="text-[11px] font-semibold text-red-300">Runs are deleted for good: there is no trash for them.</p>
      <div className={off ? "space-y-2 opacity-50" : "space-y-2"}>
        <div role="radiogroup" aria-label="How the conditions are combined" className="flex flex-wrap gap-4">
          {(["and", "or"] as const).map((combine) => (
            <label key={combine} className={check}>
              <input type="radio" name="run-combine" disabled={off} checked={rule.combine === combine}
                onChange={() => set({ combine })} className="accent-emerald-500" />
              {combine === "and" ? "All of these hold (AND)" : "Any of these holds (OR)"}
            </label>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <label className={check}>
            <input type="checkbox" disabled={off} checked={rule.keep_latest !== null}
              onChange={(e) => set({ keep_latest: e.target.checked ? 20 : null })} className="accent-emerald-500" />
            Beyond the latest runs of its workflow
          </label>
          {rule.keep_latest !== null && (
            <NumberField hideLabel label="Runs to keep per workflow" disabled={off} value={rule.keep_latest} onChange={(keep_latest) => set({ keep_latest })} />
          )}
        </div>
        <label className={check}>
          <input type="checkbox" disabled={off} checked={rule.successful} onChange={(e) => set({ successful: e.target.checked })} className="accent-emerald-500" />
          Successful
        </label>
        <label className={check}>
          <input type="checkbox" disabled={off} checked={rule.failed} onChange={(e) => set({ failed: e.target.checked })} className="accent-emerald-500" />
          Failed, or finished with errors
        </label>
        <div className="flex items-center gap-2">
          <label className={check}>
            <input type="checkbox" disabled={off} checked={rule.older_than !== null}
              onChange={(e) => set({ older_than: e.target.checked ? { value: 30, unit: "days" } : null })} className="accent-emerald-500" />
            Older than
          </label>
          {rule.older_than && (
            <>
              <NumberField hideLabel label="Age of a run" disabled={off} value={rule.older_than.value}
                onChange={(value) => set({ older_than: rule.older_than && { ...rule.older_than, value } })} />
              <select aria-label="Unit of the age" disabled={off} value={rule.older_than.unit} className={`${dsFieldCls} w-28!`}
                onChange={(e) => set({ older_than: rule.older_than && { ...rule.older_than, unit: e.target.value as "hours" | "days" } })}>
                <option value="hours">hours</option>
                <option value="days">days</option>
              </select>
            </>
          )}
        </div>
      </div>
      {rule.enabled && text && <p data-testid="run-rule" className="text-slate-200">{text}</p>}
      <p className="text-[11px] text-slate-500">
        Never touched: runs that go on, wait or have an open approval, and those that ended within the last hour.
      </p>
    </fieldset>
  );
}

const date = (iso: string) => (Number.isNaN(Date.parse(iso)) ? iso : new Date(iso).toLocaleDateString());

/** What the new rules would delete now. Saving needs a yes to this. */
function PreviewDialog({ preview, trashDays, onConfirm, onClose }: {
  preview: AutocleanPreview;
  trashDays: number;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { scripts, agents, runs } = preview;
  const nothing = scripts.count + agents.count + runs.count === 0;

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <ModalShell title="What these rules delete now" onClose={onClose}>
      <div className="max-h-[60vh] overflow-y-auto space-y-3 text-xs text-slate-300">
        {nothing && <p>Nothing matches right now. From now on carrier checks every few hours and deletes what does.</p>}
        <PreviewItems title="Scripts" part={scripts} trashDays={trashDays} />
        <PreviewItems title="Agents" part={agents} trashDays={trashDays} />
        {runs.count > 0 && (
          <section aria-label="Runs" className="space-y-1">
            <h3 className="font-semibold text-white">Runs: {runs.count}</h3>
            <p className="font-semibold text-red-300">They are deleted for good and cannot be restored.</p>
            <ul className="space-y-0.5">
              {runs.workflows.map((w) => (
                <li key={w.workflow_id}>
                  {w.name || w.workflow_id}: {w.count} <span className="text-slate-500">({date(w.oldest)} to {date(w.newest)})</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className="px-3 py-1.5 text-xs rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700">Cancel</button>
        <button type="button" disabled={busy} onClick={() => void confirm()}
          className="px-3 py-1.5 text-xs rounded-lg bg-red-700 font-semibold text-white hover:bg-red-600 disabled:opacity-40">
          {nothing ? "Save the rules" : "Save and let carrier delete these"}
        </button>
      </div>
    </ModalShell>
  );
}

function PreviewItems({ title, part, trashDays }: { title: string; part: CleanPreviewPart; trashDays: number }) {
  if (part.count === 0 && part.unknown === 0) return null;
  const more = part.count - part.items.length;
  return (
    <section aria-label={title} className="space-y-1">
      <h3 className="font-semibold text-white">{title}: {part.count}</h3>
      {part.count > 0 && <p className="text-slate-500">They go to the trash for {trashDays} days.</p>}
      <ul className="space-y-0.5">
        {part.items.map((item) => (
          <li key={item.id}>
            {item.name || item.id}{" "}
            <span className="text-slate-500">
              ({item.reason}; {item.last_used_at ? `last used ${formatLastSeen(item.last_used_at)}` : "last use unknown"})
            </span>
          </li>
        ))}
        {more > 0 && <li className="text-slate-500">and {more} more</li>}
      </ul>
      {part.unknown > 0 && (
        <p className="text-slate-500">
          {part.unknown} with unknown last use {part.unknown === 1 ? "is" : "are"} kept: unknown does not count as unused.
        </p>
      )}
    </section>
  );
}

"use client";

import { useRef, useState } from "react";
import { CircleAlert, Loader2 } from "lucide-react";
import { applyIntegrationSetups, checkIntegrationSetups } from "@/lib/api";
import { isBlocking, isProposable, isUnstaffed, needsOf, placesOf, withIncluded } from "@/lib/integrationSetups";
import {
  changedOptions, needsTargets, optionsBySetup, refusedOption, type OptionDrafts,
} from "@/lib/setupOptions";
import type { AppliedSetups, IntegrationSetup, IntegrationSetupsView, SetupCasting } from "@/lib/types";
import { dsFieldMonoCls } from "../fieldStyles";
import { ErrorLine, Field } from "./IntegrationSettingsParts";
import { SetupNeeds } from "./IntegrationSetupNeeds";
import { SetupOptions, TargetChecks } from "./IntegrationSetupOptions";
import { SetupResult } from "./IntegrationSetupResult";

const primaryCls = "flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed";
const plainCls = "px-3 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-300 text-xs disabled:opacity-40";

function toggled(list: string[], item: string): string[] {
  return list.includes(item) ? list.filter((i) => i !== item) : [...list, item];
}

function Casting({ casting, workflows }: { casting: SetupCasting; workflows: IntegrationSetup["workflows"] }) {
  const places = placesOf(casting, workflows);
  return (
    <li>
      <span className="text-slate-300">{casting.roles[0]}</span>:{" "}
      {casting.agent_id && <><span className="font-mono">{casting.agent_id}</span> ({casting.shipped ? "shipped" : "yours"})</>}
      {isUnstaffed(casting) && (
        <span className="text-amber-300">
          <CircleAlert aria-hidden className="inline w-3 h-3 mr-0.5" />
          nobody fits, so the workflow stops here or asks a person. Give an agent the role {casting.roles.join(" or ")}.
        </span>
      )}
      {!casting.agent_id && !isUnstaffed(casting) && "nobody, the workflow goes on without"}
      {casting.conditional && <span> · asked only where the workflow allows it</span>}
      {casting.passed_over.length > 0 && (
        <span className="text-amber-300"> Not used, because others may change it: {casting.passed_over.join(", ")}</span>
      )}
      {places && <span className="block pl-3 text-[10px]">{places}</span>}
    </li>
  );
}

function SetupChoice({ setup, checked, comesWith, onToggle, children }: {
  setup: IntegrationSetup;
  checked: boolean;
  /** Selected through another setup. */
  comesWith: boolean;
  onToggle: () => void;
  /** Its options. */
  children?: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-slate-800 p-3 space-y-1">
      <label className="flex items-center gap-2 text-xs font-semibold text-slate-200">
        <input type="checkbox" checked={checked} disabled={comesWith} onChange={onToggle} />
        {setup.name}
        {setup.installed && <span className="text-[10px] font-normal text-emerald-400">installed</span>}
      </label>
      <p className="text-[11px] text-slate-400">{setup.description}</p>
      {checked && (
        <ul aria-label={`Agents of ${setup.name}`} className="text-[11px] text-slate-500 space-y-0.5">
          {/* The same role may be there twice: another step may get another agent. */}
          {setup.agents.map((casting, i) => <Casting key={i} casting={casting} workflows={setup.workflows} />)}
        </ul>
      )}
      {!checked && setup.installed && !!setup.options?.length && (
        <p className="text-[11px] text-slate-500">Select it to change its options.</p>
      )}
      {checked && children}
    </div>
  );
}

/** Choose setups, their options and repositories, see what is missing, then install or change them. */
export function IntegrationSetupWizard({ view, onApplied, onClose, onSkip }: {
  view: IntegrationSetupsView;
  /** Also after a failure, which may have left a part of it. */
  onApplied: () => void;
  onClose: () => void;
  /** Close and do not suggest it again. */
  onSkip: () => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [targets, setTargets] = useState<string[]>([]);
  const [ciWorkflow, setCiWorkflow] = useState("");
  const [drafts, setDrafts] = useState<OptionDrafts>({});
  const [propose, setPropose] = useState(false);
  const [checked, setChecked] = useState<IntegrationSetupsView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [applied, setApplied] = useState<AppliedSetups | null>(null);
  // Counts selections: the answer to an earlier one is out of date.
  const latest = useRef(0);

  /** After every change of the selection: the check and the consent were about another one. */
  function changed() {
    latest.current += 1;
    setChecked(null);
    setPropose(false);
    setError(null);
  }

  const setups = checked?.setups ?? view.setups;
  const wanted = withIncluded(view.setups, selected);
  const needs = checked ? needsOf(checked.setups, wanted) : [];
  const files = needs.filter(isProposable);
  // Of the view: it is loaded again after an attempt that may have stored a part.
  const optionsOf = optionsBySetup(view.setups, wanted);
  const shownOptions = [...optionsOf.values()].flat();
  const refused = refusedOption(error, shownOptions);
  const wantedSetups = view.setups.filter((s) => wanted.includes(s.key));
  const asksForTargets = wantedSetups.length === 0 || wantedSetups.some(needsTargets);
  const scopeTargets = asksForTargets ? targets : [];
  // Backends without options ask for this one only.
  const withoutOptions = view.setups.every((s) => s.options === undefined);
  const asksForCi = withoutOptions && (ciWorkflow !== "" || needs.some((n) => n.key === "merge_workflow" && n.status !== "done"));
  const legacy: Record<string, unknown> = ciWorkflow.trim() ? { ci_workflow: ciWorkflow.trim() } : {};
  const options = withoutOptions ? legacy : changedOptions(shownOptions, drafts);

  function resetOption(key: string) {
    setDrafts((d) => Object.fromEntries(Object.entries(d).filter(([k]) => k !== key)));
    changed();
  }

  async function attempt(work: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The setup failed");
    } finally {
      setBusy(false);
    }
  }

  const check = () => attempt(async () => {
    const asked = latest.current;
    const answer = await checkIntegrationSetups(view.integration, { targets: scopeTargets, options });
    if (asked !== latest.current) return;
    setChecked(answer);
    // Checked again: the consent was about the files of the last answer.
    setPropose(false);
  });
  const apply = () => attempt(async () => {
    try {
      setApplied(await applyIntegrationSetups(view.integration, {
        setups: selected, targets: scopeTargets, options, propose_changes: propose && files.length > 0,
      }));
    } finally {
      onApplied();
    }
  });

  if (applied) return <SetupResult applied={applied} onClose={onClose} />;
  return (
    <div role="group" aria-label={`Set up ${view.label} workflows`} className="space-y-3 rounded-lg border border-slate-700 p-3">
      <p className="text-[11px] text-slate-400">
        carrier ships agents and workflows for {view.label}. Choose what you want: nothing else is installed, and nothing
        you made is changed. Your own agents with a fitting role are used before the shipped ones.
      </p>
      {setups.map((setup) => {
        const comesWith = wanted.includes(setup.key) && !selected.includes(setup.key);
        return (
          <SetupChoice key={setup.key} setup={setup} checked={wanted.includes(setup.key)} comesWith={comesWith}
            onToggle={() => { setSelected((s) => toggled(s, setup.key)); changed(); }}>
            <SetupOptions label={`Options of ${setup.name}`} options={optionsOf.get(setup.key) ?? []} all={shownOptions}
              drafts={drafts} targets={view.targets} refused={refused} onReset={resetOption}
              onChange={(key, value) => { setDrafts((d) => ({ ...d, [key]: value })); changed(); }} />
          </SetupChoice>
        );
      })}
      {asksForTargets ? (
        <fieldset className="space-y-1">
          <legend className="text-[11px] font-semibold text-slate-300">Repositories</legend>
          {view.targets.length === 0 && <p className="text-[11px] text-amber-300">carrier has access to none yet.</p>}
          <TargetChecks targets={view.targets} selected={targets}
            onToggle={(target) => { setTargets((t) => toggled(t, target)); changed(); }} />
        </fieldset>
      ) : (
        <p className="text-[11px] text-slate-400">No repositories have to be selected for this.</p>
      )}
      <SetupNeeds needs={needs} />
      {asksForCi && (
        <Field label="Workflow that has to succeed before a merge" hint="File name in .github/workflows; check again after a change.">
          <input type="text" value={ciWorkflow} aria-label="Workflow that has to succeed before a merge" placeholder="ci.yml"
            onChange={(e) => { setCiWorkflow(e.target.value); changed(); }} className={dsFieldMonoCls} />
        </Field>
      )}
      {files.length > 0 && (
        <label className="flex items-start gap-2 text-[11px] text-slate-300">
          <input type="checkbox" checked={propose} onChange={(e) => setPropose(e.target.checked)} className="mt-0.5" />
          Open a pull request with the missing files in each repository, or one for each branch that needs some. carrier
          never pushes to those branches; you review and merge it.
        </label>
      )}
      <ErrorLine error={refused ? null : error} />
      <div className="flex items-center gap-2">
        {checked ? (
          <button type="button" onClick={() => void apply()} disabled={busy || needs.some(isBlocking)} className={primaryCls}>
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}{wantedSetups.every((s) => s.installed) ? "Apply changes" : "Set up"}
          </button>
        ) : (
          <button type="button" onClick={() => void check()} disabled={busy || !selected.length || (asksForTargets && !targets.length)} className={primaryCls}>
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}Check prerequisites
          </button>
        )}
        {checked && (
          <button type="button" onClick={() => void check()} disabled={busy} className={plainCls}>Check again</button>
        )}
        <button type="button" onClick={onClose} disabled={busy} className={plainCls}>Close</button>
        {view.suggested && (
          <button type="button" onClick={onSkip} disabled={busy} className={plainCls}>Skip, do not suggest again</button>
        )}
      </div>
    </div>
  );
}

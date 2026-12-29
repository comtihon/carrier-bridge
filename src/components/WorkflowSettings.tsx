"use client";

import { useState } from "react";
import { clsx } from "clsx";
import { ArrowLeft, ArrowRight, Check, Copy, Sparkles, Workflow } from "lucide-react";
import type { BrainAccess, EditableWorkflowDefinition } from "@/lib/types";
import { WorkflowApproversField } from "./ApproversField";
import { BrainAccessSelect, brainAccessOf } from "./BrainAccess";
import { DescriptionField } from "./DescriptionField";
import { newWorkflowDraft, type WorkflowKind } from "./dynamic/dynamicWorkflow";
import { dsFieldCls, dsFieldMonoCls } from "./fieldStyles";
import { useConcurrencyLimits } from "@/hooks/useConcurrencyLimits";
import { useUnsavedChanges } from "./shell/unsavedChanges";

const KINDS: Array<{ kind: WorkflowKind; label: string; hint: string; icon: typeof Workflow }> = [
  { kind: "manual", label: "Manual", hint: "You draw the steps on a canvas.", icon: Workflow },
  { kind: "auto", label: "Auto", hint: "You pick the agents; each run is planned from its request.", icon: Sparkles },
];

/** What a manual and an auto-workflow have in common. */
export interface WorkflowSettings {
  id: string;
  name: string;
  description: string;
  use_meta_llm: boolean;
  use_storage: boolean;
  brain_access: BrainAccess;
  /** Who may answer its approvals; undefined where the backend has none. */
  approvers?: string[];
  /** Runs at once; none: no limit. */
  max_concurrency?: number | null;
}

const slug = (text: string) => text.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-_]/g, "");

/** The settings both types of workflow share. The type is fixed unless `onKindChange` is given, the id unless `idEditable`. */
export function WorkflowSettingsFields({ value, onChange, kind, onKindChange, idEditable = false, readonly = false }: {
  value: WorkflowSettings;
  onChange: (patch: Partial<WorkflowSettings>) => void;
  kind: WorkflowKind;
  onKindChange?: (kind: WorkflowKind) => void;
  idEditable?: boolean;
  readonly?: boolean;
}) {
  return (
    <div className="space-y-4">
      <fieldset disabled={!onKindChange} className="min-w-0">
        <legend className="mb-1.5 text-xs font-medium text-slate-400">
          Type <span className="text-slate-500 font-normal">— {onKindChange ? "cannot be changed later" : "fixed when the workflow was created"}</span>
        </legend>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {KINDS.map(({ kind: option, label, hint, icon: Icon }) => (
            <label key={option} className={clsx(
              "flex items-start gap-2.5 rounded-lg border px-3 py-2.5 transition-colors",
              option === kind ? "border-violet-600 bg-violet-950/40" : "border-slate-700 bg-slate-800/40",
              onKindChange ? "cursor-pointer hover:border-violet-500" : option !== kind && "opacity-50",
            )}>
              <input
                type="radio"
                name={`workflow-type-${value.id}`}
                aria-label={label}
                checked={option === kind}
                onChange={() => onKindChange?.(option)}
                className="mt-0.5 accent-violet-500"
              />
              <span className="min-w-0">
                <span className="flex items-center gap-1.5 text-sm font-medium text-slate-200">
                  <Icon className="w-3.5 h-3.5 text-violet-400" aria-hidden />{label}
                </span>
                <span className="block text-[11px] text-slate-500">{hint}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="space-y-1.5">
        <label htmlFor="workflow-name" className="text-xs font-medium text-slate-400">Name</label>
        <input id="workflow-name" className={dsFieldCls} value={value.name} disabled={readonly}
          onChange={(e) => onChange({ name: e.target.value })} />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="workflow-id" className="text-xs font-medium text-slate-400">
          ID {idEditable && <span className="text-slate-500 font-normal">— how the API and other workflows refer to it; cannot be changed later</span>}
        </label>
        <div className="flex items-center gap-1.5">
          <input id="workflow-id" className={dsFieldMonoCls} value={value.id} readOnly={!idEditable}
            onChange={(e) => onChange({ id: slug(e.target.value) })} />
          <CopyId id={value.id} />
        </div>
      </div>

      <DescriptionField kind="workflow" value={value.description} disabled={readonly}
        placeholder="What does this workflow do?" onChange={(description) => onChange({ description })} />

      <label className="flex items-center gap-2 text-xs text-slate-300">
        <input type="checkbox" className="accent-violet-500" checked={value.use_meta_llm} disabled={readonly}
          onChange={(e) => onChange({ use_meta_llm: e.target.checked })} />
        {kind === "auto"
          ? "Quality-gate every job's output with the meta-LLM (a rejected output is retried like a failure)"
          : "Use Meta-LLM"}
      </label>

      {/* Only a Storage step uses it, and an auto-workflow has no drawn steps. */}
      {kind === "manual" && (
        <label className="flex items-center gap-2 text-xs text-slate-300">
          <input type="checkbox" className="accent-violet-500" checked={value.use_storage} disabled={readonly}
            onChange={(e) => onChange({ use_storage: e.target.checked })} />
          <span>Use storage <span className="text-slate-500">— values that survive between runs, for Storage steps</span></span>
        </label>
      )}

      <div className="space-y-1.5">
        <p className="text-xs font-medium text-slate-400">Brain access</p>
        <BrainAccessSelect
          value={value.brain_access}
          onChange={(brain_access) => onChange({ brain_access })}
          disabled={readonly}
          hint="Agents in this workflow get at most this access."
          hintClassName="mt-1"
          className={clsx(dsFieldCls, "max-w-60")}
        />
      </div>

      <WorkflowApproversField value={value.approvers} disabled={readonly} onChange={(approvers) => onChange({ approvers })} />
      <WorkflowLimitField value={value.max_concurrency ?? null} disabled={readonly}
        onChange={(max_concurrency) => onChange({ max_concurrency })} />
    </div>
  );
}

/** Hidden on a carrier that has no limit for workflows. */
function WorkflowLimitField({ value, onChange, disabled }: {
  value: number | null;
  onChange: (limit: number | null) => void;
  disabled: boolean;
}) {
  const { limits } = useConcurrencyLimits({ live: false });
  if (!limits) return null;
  return (
    <div className="space-y-1.5">
      <label htmlFor="workflow-limit" className="text-xs font-medium text-slate-400">
        Runs at once <span className="text-slate-500 font-normal">— empty = no limit; more runs wait in a queue</span>
      </label>
      <input id="workflow-limit" type="number" min={1} step={1} placeholder="no limit" disabled={disabled}
        className={clsx(dsFieldCls, "max-w-60")} value={value ?? ""}
        onChange={(e) => {
          const limit = Math.trunc(Number(e.target.value));
          onChange(limit >= 1 ? limit : null);
        }} />
    </div>
  );
}

function CopyId({ id }: { id: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(id);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // No clipboard (plain http): the id is in the field, to select by hand.
    }
  }
  return (
    <button type="button" onClick={copy} aria-label="Copy workflow ID" title={copied ? "Copied" : "Copy workflow ID"}
      className="p-2 rounded-lg border border-slate-700 bg-slate-800 text-slate-400 hover:text-slate-200 transition-colors shrink-0">
      {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
    </button>
  );
}

/** The first page of a new workflow: its type and the shared settings. Nothing is stored yet. */
export function NewWorkflowSettings({ draft, onContinue, onCancel }: {
  draft: EditableWorkflowDefinition;
  onContinue: (workflow: EditableWorkflowDefinition) => void;
  onCancel?: () => void;
}) {
  const [kind, setKind] = useState<WorkflowKind>(draft.nodes.length ? "auto" : "manual");
  const [settings, setSettings] = useState<WorkflowSettings>({
    id: draft.id,
    name: draft.name,
    description: draft.description ?? "",
    use_meta_llm: draft.use_meta_llm ?? true,
    use_storage: draft.use_storage ?? false,
    brain_access: brainAccessOf(draft.brain_access),
    max_concurrency: draft.max_concurrency,
  });
  useUnsavedChanges(() => [kind, settings]);
  const incomplete = !settings.id || !settings.name.trim();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (incomplete) return;
    const { setup: _setup, ...started } = newWorkflowDraft(settings.id, kind);
    onContinue({ ...started, ...settings, name: settings.name.trim(), use_storage: kind === "manual" && settings.use_storage });
  }

  return (
    <form onSubmit={submit} aria-label="New workflow" className="flex-1 min-h-0 h-full flex flex-col bg-slate-950">
      <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-800 bg-slate-900/60 shrink-0">
        {onCancel && (
          <button type="button" onClick={onCancel}
            className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-white transition-colors shrink-0">
            <ArrowLeft className="w-3.5 h-3.5" />Workflows
          </button>
        )}
        <h2 className="flex-1 text-sm font-semibold text-white">New workflow</h2>
        <button type="submit" disabled={incomplete}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-700 hover:bg-violet-600 disabled:opacity-50 text-white text-xs font-semibold transition-colors">
          {kind === "auto" ? "Continue to agents" : "Continue to canvas"}<ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto px-6 py-5">
        <div className="max-w-2xl mx-auto">
          <WorkflowSettingsFields value={settings} onChange={(patch) => setSettings((s) => ({ ...s, ...patch }))}
            kind={kind} onKindChange={setKind} idEditable />
        </div>
      </div>
    </form>
  );
}

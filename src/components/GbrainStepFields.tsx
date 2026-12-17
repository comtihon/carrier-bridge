"use client";

/**
 * Property-panel fields for the three gbrain nodes (contract §2). They are
 * offered in the palette only while the backend's step-type catalogue lists
 * them, i.e. while the gbrain integration is active for the caller's team.
 */

import React, { useId } from "react";
import { clsx } from "clsx";
import type { EditableNodeConfig, GbrainStepConfig } from "@/lib/types";
import {
  GBRAIN_EVENT_TYPES, GBRAIN_OPERATION_SUGGESTIONS, GBRAIN_PHASE_SUGGESTIONS, gbrainStepProblem,
  parseGbrainArguments,
} from "@/lib/gbrainSteps";
import { useBrainsOverview } from "./BrainAccess";

const inputCls =
  "w-full px-2.5 py-1.5 rounded-md bg-slate-800 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-slate-500 transition-colors";

function Field({ label, hint, htmlFor, children }: {
  label: string; hint?: string; htmlFor?: string; children: React.ReactNode;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-baseline gap-1.5">
        <label htmlFor={htmlFor} className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{label}</label>
        {hint && <span className="text-[9px] text-slate-600 normal-case">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

/** Empty input → undefined; anything else the number (NaN kept so validation can say so). */
function numberOrUndefined(text: string): number | undefined {
  return text.trim() === "" ? undefined : Number(text);
}

interface Props {
  config: EditableNodeConfig;
  readonly: boolean;
  onChange: (patch: Partial<EditableNodeConfig>) => void;
}

function useGbrainPatch(config: EditableNodeConfig, onChange: Props["onChange"]) {
  const cfg: GbrainStepConfig = config.gbrain ?? {};
  const set = (patch: Partial<GbrainStepConfig>) => onChange({ gbrain: { ...cfg, ...patch } });
  return { cfg, set };
}

/** The brain the node talks to; unset = the brain of the workflow's team. */
function BrainField({ cfg, set, readonly }: {
  cfg: GbrainStepConfig; set: (p: Partial<GbrainStepConfig>) => void; readonly: boolean;
}) {
  const overview = useBrainsOverview();
  const id = useId();
  const brains = overview?.brains ?? [];
  const known = !cfg.brain || brains.some((b) => b.id === cfg.brain);
  return (
    <Field label="Brain" hint="default: the workflow team's brain" htmlFor={id}>
      <select id={id} value={cfg.brain ?? ""} disabled={readonly}
        onChange={(e) => set({ brain: e.target.value || undefined })} className={inputCls}>
        <option value="">Workflow team&apos;s brain</option>
        {brains.map((b) => (
          <option key={b.id} value={b.id}>{b.name}{b.scope === "team" ? " (team brain)" : " (default brain)"}</option>
        ))}
        {!known && <option value={cfg.brain}>{cfg.brain}</option>}
      </select>
    </Field>
  );
}

function Problem({ config }: { config: EditableNodeConfig }) {
  const problem = gbrainStepProblem(config.type, config.gbrain);
  if (!problem) return null;
  return <p role="alert" className="text-[10px] text-amber-400">Cannot save yet: {problem}.</p>;
}

export function GbrainMaintenanceFields({ config, readonly, onChange }: Props) {
  const { cfg, set } = useGbrainPatch(config, onChange);
  const ids = { phase: useId(), list: useId(), source: useId(), items: useId(), usd: useId(), batches: useId(), done: useId() };
  const phase = GBRAIN_PHASE_SUGGESTIONS.find((p) => p.phase === cfg.phase);
  return (
    <div className="space-y-3" data-testid="gbrain-maintenance-fields">
      <div className="rounded-md bg-slate-800/60 border border-slate-700 px-3 py-2 text-[11px] text-slate-300 leading-relaxed">
        Runs one gbrain maintenance phase in bounded batches, resuming from its cursor, and backs off while gbrain is
        busy. Output: the summed stats, <span className="font-mono">spent_usd</span> and the final cursor.
      </div>
      <BrainField cfg={cfg} set={set} readonly={readonly} />
      <Field label="Phase" hint={phase ? `${phase.kind} phase` : "a name from list_maintenance_phases"} htmlFor={ids.phase}>
        <input id={ids.phase} list={ids.list} type="text" value={cfg.phase ?? ""} disabled={readonly}
          onChange={(e) => set({ phase: e.target.value })} placeholder="sync" className={clsx(inputCls, "font-mono")} />
        <datalist id={ids.list}>
          {GBRAIN_PHASE_SUGGESTIONS.map((p) => <option key={p.phase} value={p.phase}>{p.kind}</option>)}
        </datalist>
      </Field>
      <Field label="Source id" hint="optional; phases that need a source" htmlFor={ids.source}>
        <input id={ids.source} type="text" value={cfg.source_id ?? ""} disabled={readonly}
          onChange={(e) => set({ source_id: e.target.value || undefined })} className={clsx(inputCls, "font-mono")} />
      </Field>
      <div className="grid grid-cols-3 gap-2">
        <Field label="Max items" hint="per batch" htmlFor={ids.items}>
          <input id={ids.items} type="number" min={1} value={cfg.max_items ?? ""} disabled={readonly}
            onChange={(e) => set({ max_items: numberOrUndefined(e.target.value) })} className={inputCls} />
        </Field>
        <Field label="Max USD" hint="per batch" htmlFor={ids.usd}>
          <input id={ids.usd} type="number" min={0} step="0.01" value={cfg.max_usd_per_batch ?? ""} disabled={readonly}
            onChange={(e) => set({ max_usd_per_batch: numberOrUndefined(e.target.value) })} className={inputCls} />
        </Field>
        <Field label="Max batches" htmlFor={ids.batches}>
          <input id={ids.batches} type="number" min={1} value={cfg.max_batches ?? ""} disabled={readonly}
            onChange={(e) => set({ max_batches: numberOrUndefined(e.target.value) })} className={inputCls} />
        </Field>
      </div>
      <label htmlFor={ids.done} className="flex items-center gap-2 text-xs text-slate-300">
        <input id={ids.done} type="checkbox" checked={cfg.until_done !== false} disabled={readonly}
          onChange={(e) => set({ until_done: e.target.checked })} />
        Until done — keep running batches until the phase reports done
      </label>
      <Problem config={config} />
    </div>
  );
}

export function GbrainCallFields({ config, readonly, onChange }: Props) {
  const { cfg, set } = useGbrainPatch(config, onChange);
  const ids = { op: useId(), list: useId(), args: useId() };
  const args = parseGbrainArguments(cfg.arguments_text);
  return (
    <div className="space-y-3" data-testid="gbrain-call-fields">
      <div className="rounded-md bg-slate-800/60 border border-slate-700 px-3 py-2 text-[11px] text-slate-300 leading-relaxed">
        Calls one gbrain operation with the integration&apos;s own credentials. Only operations on the
        integration&apos;s allowlist are accepted.
      </div>
      <BrainField cfg={cfg} set={set} readonly={readonly} />
      <Field label="Operation" htmlFor={ids.op}>
        <input id={ids.op} list={ids.list} type="text" value={cfg.operation ?? ""} disabled={readonly}
          onChange={(e) => set({ operation: e.target.value })} placeholder="plan_maintenance"
          className={clsx(inputCls, "font-mono")} />
        <datalist id={ids.list}>
          {GBRAIN_OPERATION_SUGGESTIONS.map((op) => <option key={op} value={op} />)}
        </datalist>
      </Field>
      <Field label="Arguments" hint="JSON object" htmlFor={ids.args}>
        <textarea id={ids.args} rows={6} value={cfg.arguments_text ?? ""} disabled={readonly}
          onChange={(e) => set({ arguments_text: e.target.value })} spellCheck={false}
          className={clsx(inputCls, "font-mono resize-y", "error" in args && "border-amber-600")} />
      </Field>
      <Problem config={config} />
    </div>
  );
}

export function GbrainEventsFields({ config, readonly, onChange }: Props) {
  const { cfg, set } = useGbrainPatch(config, onChange);
  const ids = { poll: useId() };
  const selected = cfg.types ?? [];
  const extra = selected.filter((t) => !GBRAIN_EVENT_TYPES.some((k) => k.value === t));
  const toggle = (value: string, on: boolean) =>
    set({ types: on ? [...selected, value] : selected.filter((t) => t !== value) });
  return (
    <div className="space-y-3" data-testid="gbrain-events-fields">
      <div className="rounded-md bg-slate-800/60 border border-slate-700 px-3 py-2 text-[11px] text-slate-300 leading-relaxed">
        Polls gbrain&apos;s event outbox and starts one run per event. The cursor is kept per workflow, so no event is
        started twice.
      </div>
      <BrainField cfg={cfg} set={set} readonly={readonly} />
      <fieldset className="space-y-1">
        <legend className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
          Event types <span className="text-[9px] text-slate-600 normal-case font-normal">none ticked = every type</span>
        </legend>
        {GBRAIN_EVENT_TYPES.map((t) => (
          <label key={t.value} className="flex items-center gap-2 text-xs text-slate-300">
            <input type="checkbox" checked={selected.includes(t.value)} disabled={readonly}
              onChange={(e) => toggle(t.value, e.target.checked)} />
            <span className="font-mono">{t.value}</span>
            <span className="text-[10px] text-slate-500">{t.hint}</span>
          </label>
        ))}
        {extra.map((t) => (
          <label key={t} className="flex items-center gap-2 text-xs text-slate-300">
            <input type="checkbox" checked disabled={readonly} onChange={() => toggle(t, false)} />
            <span className="font-mono">{t}</span>
          </label>
        ))}
      </fieldset>
      <Field label="Poll interval (s)" htmlFor={ids.poll}>
        <input id={ids.poll} type="number" min={1} value={cfg.poll_interval_s ?? ""} disabled={readonly}
          onChange={(e) => set({ poll_interval_s: numberOrUndefined(e.target.value) })} className={inputCls} />
      </Field>
      <Problem config={config} />
    </div>
  );
}

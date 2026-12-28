"use client";

/**
 * Property-panel fields for the gbrain nodes (gbrain_events, gbrain_maintenance,
 * gbrain_call, gbrain_next_item). They are offered in the palette only while
 * the backend's step-type catalogue lists them, i.e. while the gbrain
 * integration is active for the caller's team and the caller may change it.
 */

import React, { useId } from "react";
import { clsx } from "clsx";
import type { EditableNodeConfig, GbrainStepConfig } from "@/lib/types";
import {
  GBRAIN_EVENT_TYPES, GBRAIN_OPERATION_SUGGESTIONS, GBRAIN_PHASE_SUGGESTIONS, gbrainBrainOptions, gbrainStepProblem,
  parseGbrainArguments, parseWritePrefixes, writePrefixesText,
} from "@/lib/gbrainSteps";
import { useUsageScope } from "./Visibility";

const inputCls =
  "w-full px-2.5 py-1.5 rounded-md bg-slate-800 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-hidden focus:border-slate-500 transition-colors";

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
  /** The backend catalogue's description of the node, when it has one. */
  description?: string;
}

function useGbrainPatch(config: EditableNodeConfig, onChange: Props["onChange"]) {
  const cfg: GbrainStepConfig = config.gbrain ?? {};
  const set = (patch: Partial<GbrainStepConfig>) => onChange({ gbrain: { ...cfg, ...patch } });
  return { cfg, set };
}

function Intro({ text }: { text: string }) {
  return (
    <div className="rounded-md bg-slate-800/60 border border-slate-700 px-3 py-2 text-[11px] text-slate-300 leading-relaxed">
      {text}
    </div>
  );
}

/**
 * The brain the node talks to: the workflow team's (default), the global one,
 * or the workflow's own team by id. The backend refuses any other team's.
 */
function BrainField({ cfg, set, readonly }: {
  cfg: GbrainStepConfig; set: (p: Partial<GbrainStepConfig>) => void; readonly: boolean;
}) {
  const scope = useUsageScope();
  const id = useId();
  const options = gbrainBrainOptions(scope?.teamId);
  // "team" is the default spelled out; show it as the default option.
  const value = cfg.brain === "team" ? "" : cfg.brain ?? "";
  const known = options.some((o) => o.value === value);
  return (
    <Field label="Brain" htmlFor={id}>
      <select id={id} value={value} disabled={readonly}
        onChange={(e) => set({ brain: e.target.value || undefined })} className={inputCls}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        {!known && <option value={value}>{value} (not allowed: another team&apos;s brain)</option>}
      </select>
    </Field>
  );
}

/** output_key and ignore_errors, shared by every gbrain node. */
function CommonFields({ config, readonly, onChange, outputPlaceholder }: Props & { outputPlaceholder: string }) {
  const ids = { out: useId(), ign: useId() };
  return (
    <>
      <Field label="Output key" hint="state key of the result" htmlFor={ids.out}>
        <input id={ids.out} type="text" value={config.output_key ?? ""} disabled={readonly}
          onChange={(e) => onChange({ output_key: e.target.value || undefined })}
          placeholder={outputPlaceholder} className={clsx(inputCls, "font-mono")} />
      </Field>
      <label htmlFor={ids.ign} className="flex items-center gap-2 text-xs text-slate-300">
        <input id={ids.ign} type="checkbox" checked={!!config.ignore_errors} disabled={readonly}
          onChange={(e) => onChange({ ignore_errors: e.target.checked || undefined })} />
        Ignore errors — record the failure in the output instead of failing the run
      </label>
    </>
  );
}

function Problem({ config }: { config: EditableNodeConfig }) {
  const problem = gbrainStepProblem(config.type, config.gbrain);
  if (!problem) return null;
  return <p role="alert" className="text-[10px] text-amber-400">Cannot save yet: {problem}.</p>;
}

export function GbrainMaintenanceFields(props: Props) {
  const { config, readonly, onChange, description } = props;
  const { cfg, set } = useGbrainPatch(config, onChange);
  const ids = {
    phase: useId(), list: useId(), source: useId(), items: useId(), usd: useId(), total: useId(), batches: useId(),
    done: useId(), dry: useId(),
  };
  const phase = GBRAIN_PHASE_SUGGESTIONS.find((p) => p.phase === cfg.phase);
  return (
    <div className="space-y-3" data-testid="gbrain-maintenance-fields">
      <Intro text={description ?? "Runs one gbrain maintenance phase in bounded batches, resuming from its cursor, and waits while gbrain is busy. Output: the summed stats, spent_usd and the final cursor."} />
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
      <div className="grid grid-cols-2 gap-2">
        <Field label="Max items" hint="per batch" htmlFor={ids.items}>
          <input id={ids.items} type="number" min={1} value={cfg.max_items ?? ""} disabled={readonly}
            onChange={(e) => set({ max_items: numberOrUndefined(e.target.value) })} className={inputCls} />
        </Field>
        <Field label="Max batches" hint="default 50" htmlFor={ids.batches}>
          <input id={ids.batches} type="number" min={1} value={cfg.max_batches ?? ""} disabled={readonly}
            onChange={(e) => set({ max_batches: numberOrUndefined(e.target.value) })} className={inputCls} />
        </Field>
        <Field label="Max USD per batch" htmlFor={ids.usd}>
          <input id={ids.usd} type="number" min={0} step="0.01" value={cfg.max_usd_per_batch ?? ""} disabled={readonly}
            onChange={(e) => set({ max_usd_per_batch: numberOrUndefined(e.target.value) })} className={inputCls} />
        </Field>
        <Field label="Max USD" hint="whole step" htmlFor={ids.total}>
          <input id={ids.total} type="number" min={0} step="0.01" value={cfg.max_usd ?? ""} disabled={readonly}
            onChange={(e) => set({ max_usd: numberOrUndefined(e.target.value) })} className={inputCls} />
        </Field>
      </div>
      <label htmlFor={ids.done} className="flex items-center gap-2 text-xs text-slate-300">
        <input id={ids.done} type="checkbox" checked={cfg.until_done !== false} disabled={readonly}
          onChange={(e) => set({ until_done: e.target.checked })} />
        Until done — keep running batches until the phase reports done
      </label>
      <label htmlFor={ids.dry} className="flex items-center gap-2 text-xs text-slate-300">
        <input id={ids.dry} type="checkbox" checked={!!cfg.dry_run} disabled={readonly}
          onChange={(e) => set({ dry_run: e.target.checked || undefined })} />
        Dry run — gbrain reports what it would do and writes nothing
      </label>
      <CommonFields {...props} outputPlaceholder="(step id)" />
      <Problem config={config} />
    </div>
  );
}

export function GbrainCallFields(props: Props) {
  const { config, readonly, onChange, description } = props;
  const { cfg, set } = useGbrainPatch(config, onChange);
  const ids = { op: useId(), list: useId(), args: useId() };
  const args = parseGbrainArguments(cfg.arguments_text);
  return (
    <div className="space-y-3" data-testid="gbrain-call-fields">
      <Intro text={description ?? "Calls one gbrain operation with the integration's own credentials. Only operations on the integration's allowlist are accepted."} />
      <BrainField cfg={cfg} set={set} readonly={readonly} />
      <Field label="Operation" htmlFor={ids.op}>
        <input id={ids.op} list={ids.list} type="text" value={cfg.operation ?? ""} disabled={readonly}
          onChange={(e) => set({ operation: e.target.value })} placeholder="plan_maintenance"
          className={clsx(inputCls, "font-mono")} />
        <datalist id={ids.list}>
          {GBRAIN_OPERATION_SUGGESTIONS.map((op) => <option key={op} value={op} />)}
        </datalist>
      </Field>
      <Field label="Arguments" hint='JSON object; a value that is one placeholder ("{item_result}") passes the object' htmlFor={ids.args}>
        <textarea id={ids.args} rows={6} value={cfg.arguments_text ?? ""} disabled={readonly}
          onChange={(e) => set({ arguments_text: e.target.value })} spellCheck={false}
          className={clsx(inputCls, "font-mono resize-y", "error" in args && "border-amber-600")} />
      </Field>
      <CommonFields {...props} outputPlaceholder="(step id)" />
      <Problem config={config} />
    </div>
  );
}

export function GbrainEventsFields(props: Props) {
  const { config, readonly, onChange, description } = props;
  const { cfg, set } = useGbrainPatch(config, onChange);
  const ids = { poll: useId(), start: useId() };
  const selected = cfg.types ?? [];
  const extra = selected.filter((t) => !GBRAIN_EVENT_TYPES.some((k) => k.value === t));
  const toggle = (value: string, on: boolean) =>
    set({ types: on ? [...selected, value] : selected.filter((t) => t !== value) });
  return (
    <div className="space-y-3" data-testid="gbrain-events-fields">
      <Intro text={description ?? "Polls gbrain's event outbox and starts one run per event. The cursor is kept per workflow, so no event starts this workflow twice."} />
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
      <div className="grid grid-cols-2 gap-2">
        <Field label="Poll interval (s)" htmlFor={ids.poll}>
          <input id={ids.poll} type="number" min={1} value={cfg.poll_interval_s ?? ""} disabled={readonly}
            onChange={(e) => set({ poll_interval_s: numberOrUndefined(e.target.value) })} className={inputCls} />
        </Field>
        <Field label="Start from" hint="a new trigger" htmlFor={ids.start}>
          <select id={ids.start} value={cfg.start_from ?? "latest"} disabled={readonly}
            onChange={(e) => set({ start_from: e.target.value as "latest" | "earliest" })} className={inputCls}>
            <option value="latest">Latest — only new events</option>
            <option value="earliest">Earliest — replay the retained outbox</option>
          </select>
        </Field>
      </div>
      <CommonFields {...props} outputPlaceholder="gbrain_event" />
      <Problem config={config} />
    </div>
  );
}

export function GbrainNextItemFields(props: Props) {
  const { config, readonly, onChange, description } = props;
  const { cfg, set } = useGbrainPatch(config, onChange);
  const ids = { items: useId(), usd: useId() };
  return (
    <div className="space-y-3" data-testid="gbrain-next-item-fields">
      <Intro text={description ?? "Loop head of an agentic phase: hands out the next planned item on each visit, and nothing once the plan is done or the next item would exceed the budget. Route the empty case out of the loop."} />
      <BrainField cfg={cfg} set={set} readonly={readonly} />
      <Field label="Items" hint="placeholder naming the planned item list" htmlFor={ids.items}>
        <input id={ids.items} type="text" value={cfg.items ?? ""} disabled={readonly}
          onChange={(e) => set({ items: e.target.value })} placeholder="{plan.result.items}"
          className={clsx(inputCls, "font-mono")} />
      </Field>
      <Field label="Max USD" hint="budget across the items" htmlFor={ids.usd}>
        <input id={ids.usd} type="number" min={0} step="0.01" value={cfg.max_usd ?? ""} disabled={readonly}
          onChange={(e) => set({ max_usd: numberOrUndefined(e.target.value) })} className={inputCls} />
      </Field>
      <CommonFields {...props} outputPlaceholder="item" />
      <Problem config={config} />
    </div>
  );
}

/**
 * An agent step's own brain write prefixes, narrowing that visit's grant —
 * typically "{item.slug_prefixes}" inside an agentic gbrain loop. Only
 * meaningful when the workflow's brain access is write.
 */
export function BrainWritePrefixesField({ config, readonly, onChange }: Omit<Props, "description">) {
  const id = useId();
  const [text, setText] = React.useState(writePrefixesText(config.brain_write_prefixes));
  return (
    <Field label="Brain write prefixes" hint='this step only; a list, or one placeholder like {item.slug_prefixes}' htmlFor={id}>
      <input id={id} type="text" value={text} disabled={readonly}
        onChange={(e) => { setText(e.target.value); onChange({ brain_write_prefixes: parseWritePrefixes(e.target.value) }); }}
        placeholder="{item.slug_prefixes}" className={clsx(inputCls, "font-mono")} />
    </Field>
  );
}

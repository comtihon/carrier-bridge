"use client";

/** The options of a setup as a form, by their type. Generic over the integration. */

import { useId, useState } from "react";
import {
  currentValue, dailySchedule, dailyTime, describeValue, formOf, goneTargets, isChanged, sameTarget,
  type OptionDrafts, type TargetSettings,
} from "@/lib/setupOptions";
import type { SetupChoiceValue, SetupOption } from "@/lib/types";
import { dsFieldCls, dsFieldMonoCls } from "../fieldStyles";

const linkCls = "text-sky-300 hover:underline";
const rowCls = "flex items-center gap-2 text-[11px] text-slate-300";

/** What every control tells assistive technology about its option. */
interface Described {
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
}

interface FieldProps<T> {
  name: string;
  value: T;
  onChange: (value: T) => void;
  described: Described;
}

export function TargetChecks({ targets, selected, onToggle }: {
  targets: string[];
  selected: string[];
  onToggle: (target: string) => void;
}) {
  return (
    <div className="max-h-40 overflow-y-auto space-y-0.5">
      {targets.map((target) => (
        <label key={target} className={`${rowCls} font-mono`}>
          <input type="checkbox" checked={selected.some((s) => sameTarget(s, target))} onChange={() => onToggle(target)} />
          {target}
        </label>
      ))}
    </div>
  );
}

function ChoiceSelect({ name, value, choices, unset, onChange, described }: FieldProps<string> & {
  choices: SetupChoiceValue[];
  /** Text of the empty choice; none: only there while nothing is chosen. */
  unset?: string;
}) {
  const known = value === "" || choices.some((choice) => choice.value === value);
  return (
    <select aria-label={name} value={value} onChange={(e) => onChange(e.target.value)} className={dsFieldCls} {...described}>
      {(unset || value === "") && <option value="">{unset ?? "Not set"}</option>}
      {!known && <option value={value}>{value}</option>}
      {choices.map((choice) => <option key={choice.value} value={choice.value}>{choice.name}</option>)}
    </select>
  );
}

function ScheduleField({ name, value, onChange, described, timeZone }: FieldProps<string> & { timeZone: string | null }) {
  const [asCron, setAsCron] = useState(false);
  const time = dailyTime(value);
  const cron = asCron || (value !== "" && time === null);
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <select aria-label={`${name}: how often`} value={cron ? "cron" : "daily"} className={dsFieldCls}
          onChange={(e) => {
            setAsCron(e.target.value === "cron");
            if (e.target.value === "daily" && time === null) onChange(dailySchedule("00:00"));
          }}>
          <option value="daily">Once a day</option>
          <option value="cron">Other times (cron)</option>
        </select>
        {cron ? (
          <input type="text" aria-label={name} value={value} placeholder="0 0 * * 1-5" className={dsFieldMonoCls}
            onChange={(e) => onChange(e.target.value)} {...described} />
        ) : (
          <input type="time" aria-label={name} value={time ?? ""} className={dsFieldCls}
            onChange={(e) => onChange(dailySchedule(e.target.value))} {...described} />
        )}
      </div>
      {cron && <p className="text-[10px] text-slate-500">Five fields: minute, hour, day of the month, month, weekday.</p>}
      {timeZone && <p className="text-[10px] text-slate-500">In the time zone {timeZone}.</p>}
    </div>
  );
}

/** IANA names the browser knows; some leave UTC out. */
function timeZones(): string[] {
  const known = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  return known.includes("UTC") ? known : ["UTC", ...known];
}

function TimeZoneField({ name, value, onChange, described }: FieldProps<string>) {
  const id = useId();
  return (
    <>
      <input type="text" aria-label={name} value={value} list={id} placeholder="Europe/Berlin" className={dsFieldMonoCls}
        onChange={(e) => onChange(e.target.value)} {...described} />
      <datalist id={id}>{timeZones().map((zone) => <option key={zone} value={zone} />)}</datalist>
    </>
  );
}

/** A stored target carrier cannot reach. The backend refuses it in a changed list. */
function Gone({ target, onRemove }: { target: string; onRemove: () => void }) {
  return (
    <div className={rowCls}>
      <span className="font-mono">{target}</span>
      <span className="text-amber-300">carrier has no access any more; remove it to change this option</span>
      <button type="button" aria-label={`Remove ${target}`} onClick={onRemove} className={linkCls}>Remove</button>
    </div>
  );
}

function TargetsField({ value, onChange, targets }: Omit<FieldProps<string[]>, "name" | "described"> & { targets: string[] }) {
  const without = (target: string) => value.filter((name) => !sameTarget(name, target));
  return (
    <div className="space-y-1">
      {goneTargets(value, targets).map((target) => (
        <Gone key={target} target={target} onRemove={() => onChange(without(target))} />
      ))}
      {targets.length === 0 && <p className="text-[11px] text-amber-300">carrier has access to none yet.</p>}
      <TargetChecks targets={targets} selected={value}
        onToggle={(target) => {
          const rest = without(target);
          onChange(rest.length < value.length ? rest : [...value, target]);
        }} />
    </div>
  );
}

function TargetSettingsField({ option, value, onChange, targets, described }: Omit<FieldProps<TargetSettings>, "name"> & {
  option: SetupOption;
  targets: string[];
}) {
  const named = Object.keys(value);
  const gone = goneTargets(named, targets);
  const free = goneTargets(targets, named);
  const remove = (target: string) => onChange(Object.fromEntries(Object.entries(value).filter(([name]) => name !== target)));
  return (
    <div className="space-y-2">
      {named.map((target) => gone.includes(target) ? (
        <Gone key={target} target={target} onRemove={() => remove(target)} />
      ) : (
        <div key={target} role="group" aria-label={`${option.name}: ${target}`} className="rounded-sm border border-slate-800 p-2 space-y-1">
          <div className={rowCls}>
            <span className="font-mono flex-1">{target}</span>
            <button type="button" aria-label={`Remove ${target}`} onClick={() => remove(target)} className={linkCls}>Remove</button>
          </div>
          {(option.fields ?? []).map((field) => {
            const props = {
              name: `${field.name} (${target})`,
              value: value[target][field.key] ?? "",
              onChange: (text: string) => onChange({ ...value, [target]: { ...value[target], [field.key]: text } }),
              described,
            };
            return (
              <div key={field.key} className="flex items-center gap-2">
                <span className="w-32 shrink-0 text-[11px] text-slate-400">{field.name}</span>
                {field.choices?.length ? (
                  <ChoiceSelect {...props} choices={field.choices} unset="Default" />
                ) : (
                  <input type="text" aria-label={props.name} value={props.value} placeholder="Default" className={dsFieldMonoCls}
                    onChange={(e) => props.onChange(e.target.value)} {...described} />
                )}
              </div>
            );
          })}
        </div>
      ))}
      {free.length > 0 && (
        <select aria-label={`${option.name}: add a repository`} value="" className={dsFieldCls}
          onChange={(e) => { if (e.target.value) onChange({ ...value, [e.target.value]: {} }); }}>
          <option value="">Add a repository…</option>
          {free.map((target) => <option key={target} value={target}>{target}</option>)}
        </select>
      )}
    </div>
  );
}

function NotEditable({ value, why }: { value: unknown; why: string }) {
  return (
    <p className="text-[11px] text-slate-400">
      {why}
      {value !== null && value !== undefined && <> Now: <code className="font-mono break-all">{JSON.stringify(value)}</code></>}
    </p>
  );
}

function OptionControl({ option, value, targets, timeZone, described, onChange }: {
  option: SetupOption;
  value: unknown;
  targets: string[];
  timeZone: string | null;
  described: Described;
  onChange: (value: unknown) => void;
}) {
  const form = formOf(option, value);
  const common = { name: option.name, onChange, described };
  switch (form.kind) {
    case "text":
      return (
        <input type="text" aria-label={option.name} value={form.value} className={dsFieldMonoCls}
          onChange={(e) => onChange(e.target.value)} {...described} />
      );
    case "schedule":
      return <ScheduleField {...common} value={form.value} timeZone={timeZone} />;
    case "time_zone":
      return <TimeZoneField {...common} value={form.value} />;
    case "choice":
      return <ChoiceSelect {...common} value={form.value} choices={option.choices ?? []} />;
    case "targets":
      return <TargetsField value={form.value} targets={targets} onChange={onChange} />;
    case "target_settings":
      return <TargetSettingsField option={option} value={form.value} targets={targets} onChange={onChange} described={described} />;
    case "unknown_type":
      return <NotEditable value={value} why="This version of the UI cannot edit this option. It stays as it is." />;
    case "unknown_value":
      return <NotEditable value={value} why="It was changed to something this form cannot show. Edit it in the workflow." />;
  }
}

export function SetupOptions({ label, options, all, drafts, targets, refused, onChange, onReset }: {
  label: string;
  options: SetupOption[];
  /** Also those that are shown with another setup. */
  all: SetupOption[];
  drafts: OptionDrafts;
  targets: string[];
  /** The option whose value the backend refused, and why. */
  refused: { key: string; why: string } | null;
  onChange: (key: string, value: unknown) => void;
  onReset: (key: string) => void;
}) {
  const id = useId();
  if (options.length === 0) return null;
  const zoneOption = all.find((option) => option.type === "time_zone");
  const zone = zoneOption ? currentValue(zoneOption, drafts) : null;
  return (
    <div role="group" aria-label={label} className="space-y-3 border-t border-slate-800 pt-2">
      {options.map((option) => {
        const value = currentValue(option, drafts);
        const why = refused?.key === option.key ? refused.why : null;
        const hintId = `${id}-${option.key}-hint`;
        const errorId = `${id}-${option.key}-error`;
        const changed = isChanged(option, drafts);
        const hasDefault = typeof option.default === "string" && option.default !== "" && option.default !== value;
        const described: Described = {
          "aria-describedby": [option.description && hintId, why && errorId].filter(Boolean).join(" ") || undefined,
          "aria-invalid": why ? true : undefined,
        };
        return (
          <div key={option.key} role="group" aria-label={option.name} className="space-y-1">
            <div className={rowCls}>
              <span className="font-semibold">{option.name}</span>
              {changed && (
                <>
                  <span className="text-[10px] text-sky-300">changed</span>
                  <button type="button" aria-label={`Undo the change of ${option.name}`} onClick={() => onReset(option.key)}
                    className={`text-[10px] ${linkCls}`}>Undo</button>
                </>
              )}
            </div>
            <OptionControl option={option} value={value} targets={targets} described={described}
              timeZone={typeof zone === "string" && zone.trim() ? zone.trim() : null}
              onChange={(next) => onChange(option.key, next)} />
            {(option.description || hasDefault) && (
              <p id={hintId} className="text-[10px] text-slate-500">
                {option.description}{hasDefault && ` Default: ${describeValue(option, option.default)}.`}
              </p>
            )}
            {why && <p id={errorId} role="alert" className="text-[11px] text-red-400">{why}</p>}
          </div>
        );
      })}
    </div>
  );
}

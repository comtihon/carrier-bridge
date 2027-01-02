import React from "react";

/** Field chrome of the panels of the `github` and the `git` step. */
export const inputCls =
  "w-full px-2.5 py-1.5 rounded-md bg-slate-800 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-hidden focus:border-slate-500 transition-colors disabled:opacity-60 disabled:cursor-not-allowed";

export function Field({ label, hint, htmlFor, children }: { label: string; hint?: string; htmlFor: string; children: React.ReactNode }) {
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

export function str(v: unknown): string {
  if (v === undefined || v === null) return "";
  if (Array.isArray(v)) return v.map(String).join(", ");
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}

/** A number field may hold a `{key}` template, which a number input would not show. */
function isTemplate(v: unknown): boolean {
  return typeof v === "string" && v.trim() !== "" && !Number.isFinite(Number(v));
}

/** Inputs for the fields of a step kept as the backend stores it; an emptied one is removed from the step. */
export function stepInputs(
  prefix: string,
  value: Record<string, unknown>,
  onChange: (next: Record<string, unknown>) => void,
  readonly?: boolean,
) {
  const set = (key: string, v: unknown) => {
    const next = { ...value };
    if (v === undefined || v === "") delete next[key];
    else next[key] = v;
    onChange(next);
  };
  const setNumber = (key: string, text: string) => {
    if (text.trim() === "") set(key, undefined);
    else set(key, isTemplate(text) ? text : Number(text));
  };
  const text = (key: string, label: string, hint?: string, placeholder?: string) => (
    <Field label={label} hint={hint} htmlFor={`${prefix}-${key}`}>
      <input id={`${prefix}-${key}`} type="text" className={`${inputCls} font-mono`}
        // Written out in YAML as an object: shown, but text would replace it.
        disabled={readonly || (typeof value[key] === "object" && value[key] !== null)}
        placeholder={placeholder} value={str(value[key])} onChange={(e) => set(key, e.target.value)} />
    </Field>
  );
  const longText = (key: string, label: string, hint: string) => (
    <Field label={label} hint={hint} htmlFor={`${prefix}-${key}`}>
      <textarea id={`${prefix}-${key}`} rows={4} className={`${inputCls} resize-y`} disabled={readonly}
        value={str(value[key])} onChange={(e) => set(key, e.target.value)} />
    </Field>
  );
  const number = (key: string, label: string, hint?: string) => (
    <Field label={label} hint={hint} htmlFor={`${prefix}-${key}`}>
      <input id={`${prefix}-${key}`} type={isTemplate(value[key]) ? "text" : "number"} min={0} className={inputCls} disabled={readonly}
        value={str(value[key])} onChange={(e) => setNumber(key, e.target.value)} />
    </Field>
  );
  const flag = (key: string, label: React.ReactNode) => (
    <label className="flex items-center gap-2 text-xs text-slate-300">
      <input type="checkbox" className="accent-amber-500" disabled={readonly} checked={value[key] === true || value[key] === "true"}
        onChange={(e) => set(key, e.target.checked ? true : undefined)} />
      <span>{label}</span>
    </label>
  );
  return { set, text, longText, number, flag };
}

export function StepProblems({ problems }: { problems: string[] }) {
  if (!problems.length) return null;
  return (
    <div className="rounded-lg border border-amber-700/60 bg-amber-950/30 px-3 py-2 text-xs text-amber-200 space-y-0.5" role="alert">
      {problems.map((p) => <div key={p}>• {p}</div>)}
    </div>
  );
}

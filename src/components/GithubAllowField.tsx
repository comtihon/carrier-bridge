"use client";

import { allowedKinds, CHANGE_KINDS, toggleKind } from "@/lib/githubStep";

/** What a proposed change may contain. Kinds this UI does not know are listed and kept. */
export function GithubAllowField({ value, disabled, onChange }: {
  value: unknown;
  disabled?: boolean;
  onChange: (allow: string[] | undefined) => void;
}) {
  const allowed = allowedKinds(value);
  const unknown = allowed.filter((kind) => !CHANGE_KINDS.some((known) => known.id === kind));
  return (
    <fieldset className="space-y-1" disabled={disabled}>
      <legend className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Allowed edits</legend>
      {CHANGE_KINDS.map((kind) => (
        <label key={kind.id} className="flex items-start gap-2 text-xs text-slate-300">
          <input type="checkbox" className="accent-amber-500 mt-0.5" checked={allowed.includes(kind.id)}
            onChange={(e) => onChange(toggleKind(value, kind.id, e.target.checked))} />
          <span>{kind.label} <span className="text-[10px] text-slate-500">{kind.hint}</span></span>
        </label>
      ))}
      {unknown.length > 0 && <p className="text-[10px] text-slate-500">Also allowed: {unknown.join(", ")}</p>}
      {allowed.includes("scripts") && (
        <p role="note" className="text-[10px] text-amber-400">
          An edited script runs in CI with its secrets. Let a guard agent or a person judge the change before it is committed.
        </p>
      )}
    </fieldset>
  );
}

"use client";

import { useGitHubAppNames } from "@/hooks/useGitHubIntegration";
import { Field, inputCls } from "./githubFieldParts";

/**
 * Chooses an additional GitHub App by name; "" = `none`. Hidden on a backend
 * without such Apps, unless the step names one: that stays, marked.
 */
export function GithubAppSelect({ id, label, hint, none, value, disabled, without = "the step cannot write", onChange }: {
  id: string;
  label: string;
  hint: string;
  none: string;
  value: string;
  disabled?: boolean;
  /** What a name this carrier does not know leads to. */
  without?: string;
  onChange: (name: string) => void;
}) {
  const { names, error } = useGitHubAppNames();
  if (names === null && !value) return null;
  const known = names ?? [];
  // While the names load, or could not be loaded, nothing is known to be missing.
  const missing = value !== "" && names !== undefined && !known.includes(value);
  return (
    <Field label={label} hint={hint} htmlFor={id}>
      <select id={id} className={inputCls} disabled={disabled} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{none}</option>
        {known.map((name) => <option key={name} value={name}>{name}</option>)}
        {value && !known.includes(value) && <option value={value}>{missing ? `${value} (not configured)` : value}</option>}
      </select>
      {missing && <p className="text-[10px] text-amber-400">This carrier has no GitHub App “{value}”: {without}.</p>}
      {error && !disabled && <p className="text-[10px] text-amber-400">Could not load the names of the GitHub Apps: {error instanceof Error ? error.message : "request failed"}</p>}
    </Field>
  );
}

"use client";

import { Field, inputCls } from "./githubFieldParts";

/** A step's own condition; not the `when` of the routes leaving it. */
export function StepWhenField({ value, disabled, onChange }: {
  value: string | undefined;
  disabled?: boolean;
  onChange: (next: string | undefined) => void;
}) {
  return (
    <Field label="Run only when" hint="empty = always; else the step is skipped" htmlFor="step-when">
      <input id="step-when" type="text" className={`${inputCls} font-mono`} disabled={disabled}
        placeholder="e.g. score > 4 and approved" value={value ?? ""}
        onChange={(e) => onChange(e.target.value || undefined)} />
    </Field>
  );
}

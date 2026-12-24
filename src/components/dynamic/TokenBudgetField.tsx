"use client";

import React, { useId, useState } from "react";
import { clsx } from "clsx";
import { dsFieldCls } from "../fieldStyles";
import { TOKEN_BUDGET_PROBLEM, isTokenBudget, parseTokenBudget } from "./dynamicWorkflow";

/** `limits.token_budget`: empty = no limit (undefined). */
export function TokenBudgetField({ value, onChange, disabled }: {
  value: number | null | undefined;
  onChange: (v: number | undefined) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const [typed, setTyped] = useState("");
  const current = value ?? undefined;
  // What was typed is shown as long as it is what the value came from.
  const text = parseTokenBudget(typed) === current ? typed : String(current ?? "");
  const invalid = current !== undefined && !isTokenBudget(current);
  return (
    <div>
      <label htmlFor={id} className="block text-[11px] font-medium uppercase tracking-wide text-slate-400 mb-1">
        Token budget per pull request
      </label>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        className={clsx(dsFieldCls, "w-40 py-1")}
        placeholder="no limit"
        value={text}
        disabled={disabled}
        aria-invalid={invalid}
        aria-describedby={`${id}-help`}
        onChange={(e) => { setTyped(e.target.value); onChange(parseTokenBudget(e.target.value)); }}
      />
      {invalid && <p className="text-[11px] text-red-400 mt-1">{TOKEN_BUDGET_PROBLEM}</p>}
      <p id={`${id}-help`} className="text-[11px] text-slate-500 mt-1">
        Counts the tokens of all runs, jobs and resumes of the same pull request. Empty = no limit.
      </p>
    </div>
  );
}

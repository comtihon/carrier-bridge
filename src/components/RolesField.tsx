"use client";

import { clsx } from "clsx";
import { useAgentRoles } from "@/hooks/useAgentRoles";

/** The roles an agent may be chosen for: picked from a list, never typed. */
export function RolesField({ value, onChange, disabled }: {
  value: string[];
  onChange: (roles: string[]) => void;
  disabled?: boolean;
}) {
  const known = useAgentRoles();
  // A role the agent already has stays on offer even when the list lost it.
  const roles = [...known, ...value.filter((role) => !known.includes(role))];
  return (
    <fieldset disabled={disabled} className="space-y-1.5 min-w-0">
      <legend className="text-xs font-medium text-slate-400">
        Roles <span className="text-slate-500 font-normal">— what workflows that ask for a role may choose this agent for. Yours are chosen before the shipped ones</span>
      </legend>
      <div className="flex flex-wrap gap-1.5">
        {roles.map((role) => {
          const on = value.includes(role);
          return (
            <label key={role} className={clsx(
              "flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs transition-colors",
              disabled ? "opacity-60" : "cursor-pointer",
              on ? "border-sky-600 bg-sky-950/60 text-sky-100" : "border-slate-700 bg-slate-800 text-slate-400 hover:text-slate-200",
            )}>
              <input
                type="checkbox"
                checked={on}
                onChange={() => onChange(on ? value.filter((r) => r !== role) : [...value, role])}
                className="accent-sky-500"
              />
              {role}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

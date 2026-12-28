"use client";

import { endsByDefault, routeProblem, setEndByDefault, type DanglingRoute, type EndRoute } from "@/lib/endRoutes";

/** What a step with routes does when none of the drawn ones matches. */
export function EndRouteField({ value, conditions, dangling = [], disabled, onChange }: {
  value: EndRoute[] | undefined;
  /** Conditions of the drawn routes, in order. */
  conditions: Array<string | undefined>;
  /** Routes to steps that do not exist (see `DanglingRoutesField`). */
  dangling?: DanglingRoute[];
  disabled?: boolean;
  onChange: (next: EndRoute[] | undefined) => void;
}) {
  // A step nothing leaves ends the run anyway.
  if (!conditions.length && !dangling.length) return null;
  const problem = routeProblem(conditions, value, dangling);
  return (
    <div className="space-y-1">
      <label className="flex items-center gap-2 text-xs text-slate-300">
        <input type="checkbox" className="accent-amber-500" disabled={disabled} checked={endsByDefault(value)}
          onChange={(e) => onChange(setEndByDefault(value, e.target.checked))} />
        <span>End the run when no route matches</span>
      </label>
      {value?.filter((end) => end.when).map((end) => (
        <p key={`${end.index}:${end.when}`} className="text-[10px] text-slate-500">
          Also ends when <span className="font-mono text-amber-400/80">{end.when}</span> (edit in YAML mode)
        </p>
      ))}
      {problem && <p role="note" className="text-[10px] text-amber-400">{problem}</p>}
    </div>
  );
}

"use client";

import { X } from "lucide-react";
import type { DanglingRoute } from "@/lib/endRoutes";

/** Routes to steps that do not exist: no edge shows them, so they are listed here to be removed. */
export function DanglingRoutesField({ value, disabled, onChange }: {
  value: DanglingRoute[] | undefined;
  disabled?: boolean;
  onChange: (next: DanglingRoute[] | undefined) => void;
}) {
  if (!value?.length) return null;
  const remove = (route: DanglingRoute) => {
    const others = value.filter((r) => r !== route);
    onChange(others.length ? others : undefined);
  };
  return (
    <div role="note" className="space-y-1 text-[10px] text-amber-400">
      <p>Routes that lead to no step. A run that takes one ends there.</p>
      {value.map((route) => {
        const target = String(route.next ?? "(no step)");
        return (
          <div key={route.index} className="flex items-center gap-1 font-mono">
            <span className="flex-1 break-all">→ {target}{route.when ? ` when ${route.when}` : ""}</span>
            {!disabled && (
              <button type="button" aria-label={`Remove route to ${target}`} title="Remove route" onClick={() => remove(route)}
                className="text-slate-500 hover:text-red-400 shrink-0">
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

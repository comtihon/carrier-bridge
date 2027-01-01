"use client";

import { useId } from "react";
import type { EditableNodeConfig } from "@/lib/types";

function Option({ label, checked, disabled, onChange, children }: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
  children: React.ReactNode;
}) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label className="flex items-center gap-2 cursor-pointer">
        <input type="checkbox" checked={checked} disabled={disabled} aria-describedby={id}
          onChange={(e) => onChange(e.target.checked)}
          className="rounded-sm border-slate-600 bg-slate-800 text-sky-500" />
        <span className="text-xs text-slate-300">{label}</span>
      </label>
      <p id={id} className="text-[10px] text-slate-500 leading-relaxed">{children}</p>
    </div>
  );
}

/** What an error of the step does to the run; for the types of `canIgnoreErrors`. */
export function IgnoreErrorsFields({ config, disabled, onChange }: {
  config: EditableNodeConfig;
  disabled?: boolean;
  onChange: (patch: Partial<EditableNodeConfig>) => void;
}) {
  const isHttp = config.type === "http_call";
  return (
    <>
      {isHttp && (
        <Option label="Accept HTTP errors" checked={!!config.ignore_http_errors} disabled={disabled}
          onChange={(on) => onChange({ ignore_http_errors: on || undefined })}>
          On: an answer of 400 and above is a normal result, stored as <span className="font-mono">{"{status, body}"}</span>.
          Off (default): it is an error.
        </Option>
      )}
      <Option label="Ignore errors" checked={!!config.ignore_errors} disabled={disabled}
        onChange={(on) => onChange({ ignore_errors: on || undefined })}>
        On: the step is shown as failed, its error is stored under the output key
        as <span className="font-mono">{"{error}"}</span>, and the run goes on. Off (default): the step fails the run.
        {isHttp && " Covers every failure, also an answer of 400 and above unless HTTP errors are accepted."}
      </Option>
    </>
  );
}

"use client";

import { useEffect, useId, useState } from "react";
import { Loader2 } from "lucide-react";
import { loadIntegrationDependents, type Dependents } from "@/hooks/useIntegrations";
import { ModalShell } from "../IntegrationWorkflows";
import { dsFieldCls } from "../fieldStyles";

/**
 * Before an integration is deleted or turned off: what depends on it, and for
 * a deletion its name typed out.
 */
export function IntegrationActionDialog({ integration, label, action, onConfirm, onClose }: {
  integration: string;
  label: string;
  action: "delete" | "off";
  /** Closes the dialog itself when done; what it throws is shown here. */
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  const [dependents, setDependents] = useState<Dependents | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const checked = dependents !== null || checkError !== null;

  useEffect(() => {
    let live = true;
    loadIntegrationDependents(integration).then(
      (d) => { if (live) setDependents(d); },
      (err) => { if (live) setCheckError(err instanceof Error ? err.message : "Request failed"); },
    );
    return () => { live = false; };
  }, [integration]);

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
      setBusy(false);
    }
  }

  return (
    <ModalShell title={action === "delete" ? `Delete ${label}?` : `Turn off ${label}?`} onClose={onClose}>
      <form onSubmit={confirm} className="space-y-3 text-xs text-slate-300">
        <p>
          {action === "delete"
            ? "Its settings and stored credentials are deleted."
            : "Its settings are kept, and you can turn it on again at any time."}
        </p>
        {!checked && <p className="flex items-center gap-1.5 text-slate-500"><Loader2 className="w-3 h-3 animate-spin" />Checking what uses it…</p>}
        {checkError && <p className="text-amber-300">Could not check what uses it: {checkError}</p>}
        {dependents && (dependents.workflows.length + dependents.agents.length === 0
          ? <p className="text-slate-400">No workflow or agent uses it.</p>
          : (
            <div className="space-y-1">
              <p>These stop working or lose a part of what they do:</p>
              <ul className="max-h-48 overflow-y-auto list-disc pl-5">
                {([["workflow", dependents.workflows], ["agent", dependents.agents]] as const).flatMap(([kind, items]) =>
                  items.map((d) => (
                    <li key={`${kind}:${d.id}`}>
                      {d.name || d.id} <span className="text-slate-500">({kind}{d.reason ? `: ${d.reason}` : ""})</span>
                    </li>
                  )))}
              </ul>
            </div>
          ))}
        {action === "delete" && (
          <div className="space-y-1">
            <label htmlFor={inputId}>Type <span className="font-semibold text-white">{label}</span> to confirm</label>
            <input id={inputId} value={typed} autoComplete="off" onChange={(e) => setTyped(e.target.value)} className={dsFieldCls} />
          </div>
        )}
        {error && <p role="alert" className="text-red-400">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700">Cancel</button>
          <button type="submit" disabled={busy || !checked || (action === "delete" && typed.trim() !== label)}
            className="px-3 py-1.5 rounded-lg bg-red-800 font-semibold text-white hover:bg-red-700 disabled:opacity-40">
            {action === "delete" ? "Delete" : "Turn off"}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

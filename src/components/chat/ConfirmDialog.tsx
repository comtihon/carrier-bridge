"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { ModalShell } from "../IntegrationWorkflows";

/** Asks before something that cannot be undone; stays open with the reason when it fails. */
export function ConfirmDialog({ title, confirm, onConfirm, onClose, children }: {
  title: string;
  /** Name of the button that does it. */
  confirm: string;
  onConfirm: () => Promise<void>;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { cancelRef.current?.focus(); }, []);

  async function run() {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
    } catch (err) {
      setError(err instanceof Error ? err.message : "It did not work");
      setBusy(false);
    }
  }

  return (
    <ModalShell title={title} onClose={onClose}>
      <div className="text-xs text-slate-400 leading-relaxed wrap-break-word">{children}</div>
      {error && <p role="alert" className="text-xs text-red-400 whitespace-pre-wrap">{error}</p>}
      <div className="flex justify-end gap-2">
        <button ref={cancelRef} type="button" onClick={onClose}
          className="px-3 py-1.5 text-xs rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700 transition-colors">
          Cancel
        </button>
        <button type="button" onClick={() => void run()} disabled={busy}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg bg-red-700 text-white hover:bg-red-600 disabled:opacity-50 transition-colors">
          {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}{confirm}
        </button>
      </div>
    </ModalShell>
  );
}

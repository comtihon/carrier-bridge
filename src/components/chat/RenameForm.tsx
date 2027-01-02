"use client";

import { useState } from "react";

export function RenameForm({ title, onSave, onCancel }: { title: string; onSave: (title: string) => Promise<void>; onCancel: () => void }) {
  const [value, setValue] = useState(title);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const next = value.trim();
    if (!next || next === title) return onCancel();
    setBusy(true);
    try {
      await onSave(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rename failed");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="p-1.5 space-y-1">
      <input autoFocus aria-label="Name of the chat" value={value} disabled={busy} maxLength={200}
        onChange={(e) => setValue(e.target.value)}
        onFocus={(e) => e.target.select()}
        onKeyDown={(e) => { if (e.key === "Escape") onCancel(); }}
        className="w-full bg-slate-800 border border-slate-700 rounded-md px-2 py-1 text-xs text-slate-200 focus:outline-hidden focus:border-sky-500" />
      {error && <p role="alert" className="text-[11px] text-red-400">{error}</p>}
      <div className="flex justify-end gap-1">
        <button type="button" onClick={onCancel} className="px-2 py-0.5 text-[11px] text-slate-400 hover:text-slate-200">Cancel</button>
        <button type="submit" disabled={busy} className="px-2 py-0.5 rounded-md bg-sky-600 hover:bg-sky-500 text-[11px] font-semibold text-white disabled:opacity-50">Rename</button>
      </div>
    </form>
  );
}

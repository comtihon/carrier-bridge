"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Plus, Search, Sparkles, X } from "lucide-react";
import { clsx } from "clsx";
import { useSWRConfig } from "swr";
import { deleteScript, type ScriptSummary } from "@/lib/api";
import { isScriptListKey, useAiSearchAvailable, useAllScriptUsage, useScripts } from "@/hooks/useScriptLibrary";
import { AiScriptSearch } from "../library/AiScriptSearch";
import { ScriptCard } from "../library/ScriptCard";
import { PanelShell } from "./dock";

/** How long the typing has to pause before the server is asked. */
const SEARCH_DELAY_MS = 250;

/**
 * The script library: a grid of cards over all free space while nothing is
 * open (see `WIDE_PANELS`), a column beside an open script. Clicking a script
 * opens it in the centre editor; "New" opens an unsaved draft there.
 *
 * The list is a summary without the Python bodies. `onOpen` hands out an id,
 * and the caller fetches the script's code.
 */
export function LibraryPanel({
  onClose, onOpen, onNew, selectedId, reloadToken,
}: {
  onClose: () => void;
  onOpen: (id: string) => void;
  onNew: () => void;
  selectedId?: string | null;
  /** Bumped by the centre editor after a save so the list refreshes. */
  reloadToken?: number;
}) {
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<ScriptSummary | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text]);

  const { scripts, error: loadError, isLoading, isValidating } = useScripts(query);
  const { usage, reload: reloadUsage } = useAllScriptUsage();
  const aiAvailable = useAiSearchAvailable();
  const { mutate } = useSWRConfig();

  const seenToken = useRef(reloadToken);
  useEffect(() => {
    if (seenToken.current === reloadToken) return;
    seenToken.current = reloadToken;
    void mutate(isScriptListKey);
    void reloadUsage();
  }, [reloadToken, mutate, reloadUsage]);

  async function handleDelete(script: ScriptSummary) {
    setConfirming(null);
    setDeleteError(null);
    try {
      await deleteScript(script.id);
      await mutate(isScriptListKey);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "Delete failed");
    }
  }

  const error = deleteError ?? (loadError ? (loadError instanceof Error ? loadError.message : "Failed to load scripts") : null);
  const usageOf = new Map(usage?.map((u) => [u.id, u]));

  return (
    <>
      <PanelShell
        id="library"
        onClose={onClose}
        actions={
          <button onClick={onNew}
            title="New script"
            className="flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-semibold transition-colors">
            <Plus className="w-3 h-3" />New
          </button>
        }
      >
        <div className="flex items-center gap-1 px-2 pt-2 shrink-0">
          <div className="relative flex-1 min-w-0 max-w-2xl">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500 pointer-events-none" aria-hidden />
            <input value={text} onChange={(e) => setText(e.target.value)} aria-label="Search scripts"
              placeholder="Search name, description, code"
              className="w-full pl-8 pr-7 py-1.5 text-xs bg-slate-800/60 border border-slate-700 rounded-lg text-slate-200 placeholder:text-slate-500 focus:outline-hidden focus:border-amber-600 transition-colors" />
            {text && (
              <button type="button" aria-label="Clear search" onClick={() => setText("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300">
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
          {aiAvailable && (
            <button type="button" onClick={() => setAiOpen((open) => !open)} aria-expanded={aiOpen}
              aria-label="AI search" title="AI search: describe the script you need"
              className={clsx("shrink-0 p-1.5 rounded-lg border transition-colors",
                aiOpen ? "border-violet-700 bg-violet-950/50 text-violet-200" : "border-slate-700 bg-slate-800/60 text-slate-400 hover:text-slate-200")}>
              <Sparkles className="w-3.5 h-3.5" />
            </button>
          )}
          {isValidating && <Loader2 className="w-3 h-3 shrink-0 text-slate-600 animate-spin motion-reduce:animate-none" aria-label="Loading" />}
        </div>
        {aiOpen && aiAvailable && <AiScriptSearch onOpen={onOpen} onClose={() => setAiOpen(false)} />}
        <div className="flex-1 overflow-y-auto p-2">
          {error && (
            <p role="alert" className="mb-2 text-[10px] text-red-400 bg-red-950/30 border border-red-800 rounded-sm px-2 py-1">{error}</p>
          )}
          {isLoading && scripts.length === 0 && (
            <p className="text-[10px] text-slate-500 text-center py-3">Loading…</p>
          )}
          {!isLoading && !error && scripts.length === 0 && (query ? (
            <p className="text-xs text-slate-500 text-center py-6">No script contains “{query}”.</p>
          ) : (
            <div className="flex flex-col items-center justify-center h-32 gap-2 text-center">
              <p className="text-2xl">🐍</p>
              <p className="text-xs text-slate-500">No scripts yet.</p>
              <p className="text-[10px] text-slate-600">Save one from a Python node, or create one here.</p>
            </div>
          ))}
          <ul aria-label="Scripts" className="grid gap-2 grid-cols-[repeat(auto-fill,minmax(min(100%,16rem),1fr))]">
            {scripts.map((s) => (
              <ScriptCard key={s.id} script={s} usage={usageOf.get(s.id)} selected={selectedId === s.id}
                onOpen={() => onOpen(s.id)} onDelete={() => setConfirming(s)} />
            ))}
          </ul>
        </div>
      </PanelShell>

      {confirming && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={() => setConfirming(null)}>
          <div className="bg-slate-900 border border-slate-700 rounded-xl p-5 max-w-xs w-full mx-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <p className="text-sm font-semibold text-slate-100 mb-1">Delete script?</p>
            <p className="text-xs text-slate-400 mb-4">
              <span className="font-mono text-slate-300">{confirming.name || confirming.id}</span> will be
              permanently removed. Workflow steps that reference it will fail at run time.
            </p>
            <div className="flex gap-2 justify-end">
              <button onClick={() => setConfirming(null)}
                className="px-3 py-1.5 text-xs rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700 transition-colors">
                Cancel
              </button>
              <button onClick={() => void handleDelete(confirming)}
                className="px-3 py-1.5 text-xs rounded-lg bg-red-700 text-white hover:bg-red-600 transition-colors">
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

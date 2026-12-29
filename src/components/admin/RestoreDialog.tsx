"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { isApiStatus, type DefinitionRepo } from "@/lib/api";
import { shortCommit } from "@/lib/definitionRepos";
import { previewRestore, restoreFromRepo, type RestoreItem, type RestorePreview, type RestoreResult } from "@/lib/repoRestoreApi";
import { ModalShell } from "../IntegrationWorkflows";

const messageOf = (err: unknown) => (err instanceof Error ? err.message : "Request failed");
const keyOf = (item: RestoreItem) => `${item.kind}:${item.id}`;
const plain = "px-3 py-1.5 text-xs rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700 disabled:opacity-40";

/** Bring items back from a backup: what is in it, what is chosen, then what was restored. */
export function RestoreDialog({ repo, onRestored, onClose }: { repo: DefinitionRepo; onRestored: () => void; onClose: () => void }) {
  const [preview, setPreview] = useState<RestorePreview | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [enableWorkflows, setEnableWorkflows] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Refused because the preview is old, or the repository was syncing.
  const [outdated, setOutdated] = useState(false);
  const [result, setResult] = useState<RestoreResult | null>(null);

  const load = useCallback(() => previewRestore(repo.id).then(
    (loaded) => {
      const possible = loaded.items.filter((i) => i.action === "create" || i.action === "replace").map(keyOf);
      setPreview(loaded);
      setChosen((before) => new Set(possible.filter((key) => before.has(key))));
    },
    (err) => setError(messageOf(err)),
  ), [repo.id]);
  useEffect(() => { void load(); }, [load]);

  async function reload() {
    setPreview(null);
    setError(null);
    setOutdated(false);
    await load();
  }

  async function restore() {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      setResult(await restoreFromRepo(repo.id, { commit: preview.commit, items: [...chosen], enable_workflows: enableWorkflows }));
      onRestored();
    } catch (err) {
      setError(messageOf(err));
      setOutdated(isApiStatus(err, 409));
    } finally {
      setBusy(false);
    }
  }

  const items = preview?.items ?? [];
  const same = items.filter((i) => i.action === "same").length;
  const blocked = items.filter((i) => i.action === "blocked");
  const wereOn = items.filter((i) => i.was_enabled && chosen.has(keyOf(i))).length;
  const group = (action: RestoreItem["action"], title: string, hint: string) => (
    <ItemGroup title={title} hint={hint} items={items.filter((i) => i.action === action)} chosen={chosen} onChange={setChosen} />
  );

  return (
    <ModalShell title={`Restore from ${repo.name}`} onClose={onClose}>
      <div className="max-h-[60vh] overflow-y-auto space-y-3 text-xs text-slate-300">
        {result ? <Result result={result} /> : (
          <>
            {!preview && !error && <p className="flex items-center gap-1.5 text-slate-500"><Loader2 className="w-3.5 h-3.5 animate-spin" />Reading the backup…</p>}
            {preview && (
              <>
                <p className="text-slate-500">Backup of commit <span className="font-mono">{shortCommit(preview.commit)}</span>. Nothing changes until you restore.</p>
                {group("create", "Not in carrier", "They are created.")}
                {group("replace", "Different in carrier", "Carrier's version is overwritten with the one from the backup.")}
                {same > 0 && <p className="text-slate-500">{same} the same in carrier: nothing to restore.</p>}
                {blocked.length > 0 && (
                  <section aria-label="Cannot be restored">
                    <h3 className="font-semibold text-white">Cannot be restored</h3>
                    <ul className="text-slate-500">
                      {blocked.map((i) => <li key={i.path}><span className="font-mono text-amber-300">{i.path}</span>: {i.reason ?? "unknown reason"}</li>)}
                    </ul>
                  </section>
                )}
                {items.length === 0 && <p>The backup is empty.</p>}
                <label className="flex items-start gap-1.5">
                  <input type="checkbox" checked={enableWorkflows} onChange={(e) => setEnableWorkflows(e.target.checked)} className="mt-0.5 accent-emerald-500" />
                  <span>
                    Switch on workflows that were on when they were backed up{wereOn > 0 && ` (${wereOn} chosen)`}
                    <span className="block text-slate-500">Off: they come back switched off, so that no schedule or trigger starts by surprise.</span>
                  </span>
                </label>
              </>
            )}
          </>
        )}
      </div>
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className={plain}>{result ? "Close" : "Cancel"}</button>
        {!result && (outdated || (error && !preview)) && (
          <button type="button" onClick={() => void reload()} className={plain}>Read the backup again</button>
        )}
        {!result && (
          <button type="button" disabled={busy || outdated || chosen.size === 0} onClick={() => void restore()}
            className="px-3 py-1.5 text-xs rounded-lg bg-emerald-600 font-semibold text-white hover:bg-emerald-500 disabled:opacity-40">
            Restore {chosen.size === 1 ? "1 item" : `${chosen.size} items`}
          </button>
        )}
      </div>
    </ModalShell>
  );
}

function ItemGroup({ title, hint, items, chosen, onChange }: {
  title: string;
  hint: string;
  items: RestoreItem[];
  chosen: Set<string>;
  onChange: (chosen: Set<string>) => void;
}) {
  if (items.length === 0) return null;
  const keys = items.map(keyOf);
  const all = keys.every((key) => chosen.has(key));
  function set(changed: string[], on: boolean) {
    const next = new Set(chosen);
    for (const key of changed) if (on) next.add(key); else next.delete(key);
    onChange(next);
  }
  return (
    <section aria-label={title} className="space-y-1">
      <h3 className="font-semibold text-white">{title} <span className="font-normal text-slate-500">{hint}</span></h3>
      <label className="flex items-center gap-1.5 text-slate-400">
        <input type="checkbox" checked={all} onChange={() => set(keys, !all)} className="accent-emerald-500" />All {items.length}
      </label>
      <ul className="pl-4 space-y-0.5">
        {items.map((item) => {
          const key = keyOf(item);
          return (
            <li key={key}>
              <label className="flex items-center gap-1.5" title={item.path}>
                <input type="checkbox" checked={chosen.has(key)} onChange={(e) => set([key], e.target.checked)} className="accent-emerald-500" />
                {item.name || item.id}
                <span className="text-slate-500">{item.kind}{item.was_enabled && ", was on"}</span>
              </label>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Result({ result }: { result: RestoreResult }) {
  return (
    <div role="status" className="space-y-2">
      <p>{result.restored.length === 1 ? "1 item was restored." : `${result.restored.length} items were restored.`}</p>
      <ul className="font-mono text-slate-400">{result.restored.map((key) => <li key={key}>{key.replace(":", " ")}</li>)}</ul>
      {result.failed.length > 0 && (
        <>
          <p className="font-semibold text-red-300">Not restored:</p>
          <ul className="text-slate-400">{result.failed.map((f) => <li key={f.path}><span className="font-mono text-amber-300">{f.path}</span>: {f.error}</li>)}</ul>
        </>
      )}
    </div>
  );
}

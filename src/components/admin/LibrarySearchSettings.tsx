"use client";

import { useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { Loader2, Save } from "lucide-react";
import { isApiStatus } from "@/lib/api";
import {
  getLibrarySettings, listSearchProviders, saveLibrarySettings, type LibrarySection,
} from "@/lib/libraryApi";
import { AI_SEARCH_KEY } from "@/hooks/useScriptLibrary";
import { dsFieldCls, dsFieldMonoCls } from "../fieldStyles";
import { useUnsavedFlag } from "../shell/unsavedChanges";
import { GeneralSection } from "./GeneralAdmin";

const QUIET = { revalidateOnFocus: false, shouldRetryOnError: false } as const;

/** Administration > General: the model behind the AI search of the script library. */
export function LibrarySearchSettings() {
  const { data, error, mutate } = useSWR("/settings/library", getLibrarySettings, QUIET);
  if (!data && !error) return null;
  return (
    <GeneralSection title="Library search"
      description="The model that finds library scripts from a description. It reads only scripts the person asking may see. Without one there is no AI search.">
      {data
        ? <LibrarySearchForm key={data.version} section={data} onSaved={(saved) => void mutate(saved, { revalidate: false })} onReload={() => void mutate()} />
        : <p role="alert" className="text-xs text-red-400">{error instanceof Error ? error.message : "Failed to load this setting"}</p>}
    </GeneralSection>
  );
}

function LibrarySearchForm({ section, onSaved, onReload }: {
  section: LibrarySection;
  onSaved: (section: LibrarySection) => void;
  onReload: () => void;
}) {
  const stored = section.value.search_llm;
  const [provider, setProvider] = useState(stored?.provider ?? "");
  const [model, setModel] = useState(stored?.model ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outdated, setOutdated] = useState(false);
  const { data: providers = [] } = useSWR("/llm/providers#names", listSearchProviders, QUIET);
  const { mutate } = useSWRConfig();
  const dirty = provider !== (stored?.provider ?? "") || (!!provider && model.trim() !== (stored?.model ?? ""));
  useUnsavedFlag(dirty);
  const defaultModel = providers.find((p) => p.name === provider)?.defaultModel;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setOutdated(false);
    try {
      const saved = await saveLibrarySettings(
        { search_llm: provider ? { provider, model: model.trim() || null } : null }, section.version,
      );
      void mutate(AI_SEARCH_KEY);
      onSaved(saved);
    } catch (err) {
      setOutdated(isApiStatus(err, 409));
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={(e) => void save(e)} className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label htmlFor="library-llm-provider" className="text-xs font-medium text-slate-400">Provider</label>
          <select id="library-llm-provider" className={dsFieldCls} value={provider}
            onChange={(e) => { setProvider(e.target.value); setModel(""); }}>
            <option value="">None: no AI search</option>
            {provider && !providers.some((p) => p.name === provider) && <option value={provider}>{provider}</option>}
            {providers.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor="library-llm-model" className="text-xs font-medium text-slate-400">Model</label>
          <input id="library-llm-model" className={dsFieldMonoCls} value={model} disabled={!provider}
            placeholder={defaultModel ? `${defaultModel} (default)` : "the provider's default"}
            onChange={(e) => setModel(e.target.value)} />
        </div>
      </div>
      {error && (
        <p role="alert" className="text-xs text-red-400">
          {error}
          {outdated && <button type="button" onClick={onReload} className="ml-2 underline hover:text-red-300">Load the current setting</button>}
        </p>
      )}
      <div className="flex items-center gap-3">
        <button type="submit" disabled={saving || !dirty}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold disabled:opacity-50">
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}Save
        </button>
        {section.updated_at && (
          <span className="text-[11px] text-slate-500">
            Last changed {new Date(section.updated_at).toLocaleString()}{section.updated_by ? ` by ${section.updated_by}` : ""}
          </span>
        )}
      </div>
    </form>
  );
}

"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import type { GitHubApp, GitHubSettings } from "@/lib/types";
import { useGitHubApps } from "@/hooks/useGitHubIntegration";
import { ErrorLine } from "./IntegrationSettingsParts";
import { GitHubAppCreate } from "./GitHubAppCreate";
import { GitHubAppForm } from "./GitHubAppForm";
import { GitHubAppRow } from "./GitHubAppRow";

const addCls =
  "flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-300 text-xs disabled:opacity-40";

/** Apps besides the main one. Hidden on a backend that knows none, and until there is a main App to add to. */
export function GitHubApps({ settings }: { settings: GitHubSettings }) {
  const { view, error, mutate } = useGitHubApps();
  const [adding, setAdding] = useState<"create" | "existing" | null>(null);

  if (!view) {
    return error ? <ErrorLine error={error instanceof Error ? error.message : "Could not load the additional GitHub Apps"} /> : null;
  }
  if (!settings.configured && view.apps.length === 0) return null;

  const taken = view.apps.map((app) => app.name);
  const stored = async (saved: GitHubApp) => {
    const others = view.apps.filter((app) => app.name !== saved.name);
    const apps = [...others, saved].sort((a, b) => a.name.localeCompare(b.name));
    await mutate({ ...view, apps }, { revalidate: false });
  };

  return (
    <section className="space-y-2" aria-label="Additional GitHub Apps">
      <div className="flex items-center gap-2">
        <span className="text-xs font-semibold text-white">Additional GitHub Apps</span>
        <span className="flex-1" />
        {view.editable && (
          <>
            <button type="button" onClick={() => setAdding("create")} disabled={adding !== null} className={addCls}>
              <Plus className="w-3.5 h-3.5" />Create on GitHub
            </button>
            <button type="button" onClick={() => setAdding("existing")} disabled={adding !== null} className={addCls}>
              <Plus className="w-3.5 h-3.5" />Use an existing App
            </button>
          </>
        )}
      </div>
      <p className="text-[11px] text-slate-400 leading-relaxed">
        For writes the main App should not be allowed, such as commits to workflow files: agents never get a token of
        these Apps. A github step of a workflow chooses one by its name.
      </p>
      {adding === "create" && (
        <GitHubAppCreate available={view.can_create_app} mainSlug={settings.app_slug} taken={taken} onCancel={() => setAdding(null)} />
      )}
      {adding === "existing" && (
        <GitHubAppForm taken={taken} kmsAvailable={settings.kms_available} onCancel={() => setAdding(null)}
          onSaved={async (app) => { await stored(app); setAdding(null); }} />
      )}
      {view.apps.length === 0 ? (
        <p className="text-[11px] text-slate-500">No additional App.</p>
      ) : (
        <ul className="divide-y divide-slate-800 border border-slate-800 rounded-lg">
          {view.apps.map((app) => (
            <GitHubAppRow key={app.name} app={app} editable={view.editable} kmsAvailable={settings.kms_available}
              onStored={stored} onDeleted={() => mutate()} />
          ))}
        </ul>
      )}
    </section>
  );
}

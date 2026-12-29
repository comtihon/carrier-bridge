"use client";

import { useState } from "react";
import { ExternalLink, Loader2, Pencil, PlugZap, Trash2 } from "lucide-react";
import { deleteGitHubApp, testGitHubApp } from "@/lib/api";
import { installationsText, permissionsText } from "@/lib/githubApps";
import type { GitHubApp } from "@/lib/types";
import { ErrorLine, formatWhen, StatusPill } from "./IntegrationSettingsParts";
import { GitHubAppForm } from "./GitHubAppForm";
import { GitHubAppLimitsEditor } from "./GitHubAppLimitsEditor";

const iconCls = "p-1 rounded-sm hover:bg-slate-800 text-slate-400 hover:text-slate-100 disabled:opacity-40";

/** One additional App: what it is and may do, with its actions. */
export function GitHubAppRow({ app, editable, kmsAvailable, onStored, onDeleted }: {
  app: GitHubApp;
  editable: boolean;
  kmsAvailable: boolean;
  onStored: (app: GitHubApp) => Promise<void>;
  onDeleted: () => Promise<unknown>;
}) {
  const [busy, setBusy] = useState<"test" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);

  async function run(what: "test" | "delete", action: () => Promise<unknown>) {
    setBusy(what);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
    } finally {
      setBusy(null);
    }
  }

  const updated = formatWhen(app.updated_at);
  return (
    <li className="px-3 py-2 space-y-1" data-testid={`github-app-${app.name}`}>
      <div className="flex items-center gap-2">
        <span className="text-xs font-semibold text-slate-100">{app.name}</span>
        <span className="text-[10px] text-slate-500">{app.source === "env" ? "set by the deployment" : "configured here"}</span>
        <span className="flex-1" />
        {app.install_url && (
          <a href={app.install_url} target="_blank" rel="noreferrer" aria-label={`Install ${app.name} on repositories`}
            title="Choose its repositories on GitHub, then test it here"
            className="flex items-center gap-1 px-1.5 py-0.5 rounded-sm border border-slate-700 hover:bg-slate-800 text-slate-300 text-[11px]">
            <ExternalLink className="w-3 h-3" />Install
          </a>
        )}
        <button type="button" onClick={() => void run("test", async () => onStored(await testGitHubApp(app.name)))}
          disabled={busy !== null} aria-label={`Test ${app.name}`} title="Ask GitHub again" className={iconCls}>
          {busy === "test" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PlugZap className="w-3.5 h-3.5" />}
        </button>
        {editable && (
          <button type="button" onClick={() => setEditing(true)} disabled={busy !== null || editing}
            aria-label={`Edit ${app.name}`} title="Edit" className={iconCls}>
            <Pencil className="w-3.5 h-3.5" />
          </button>
        )}
        {editable && app.source === "ui" && (
          <button type="button" onClick={() => setConfirming(true)} disabled={busy !== null}
            aria-label={`Delete ${app.name}`} title="Delete" className={iconCls}>
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      <StatusPill status={app.status} detail={app.detail} testId={`github-app-${app.name}-status`} />
      <dl className="grid grid-cols-[auto_1fr] gap-x-2 text-[11px] text-slate-400">
        <dt className="text-slate-500">App</dt>
        <dd className="font-mono wrap-break-word">{[app.app_slug, app.app_id && `ID ${app.app_id}`].filter(Boolean).join(", ") || "unknown"}</dd>
        <dt className="text-slate-500">Permissions</dt>
        <dd className="font-mono wrap-break-word">{permissionsText(app.permissions) || "none reported"}</dd>
        <dt className="text-slate-500">Installed on</dt>
        <dd className="wrap-break-word">{installationsText(app.installations) || "no account reported"}</dd>
      </dl>
      {(updated || app.updated_by) && (
        <p className="text-[10px] text-slate-500">Last changed{updated ? ` ${updated}` : ""}{app.updated_by ? ` by ${app.updated_by}` : ""}</p>
      )}
      {confirming && (
        <div role="alertdialog" aria-label={`Delete ${app.name}`}
          className="text-[11px] text-slate-400 bg-red-950/20 border border-red-900/60 rounded-sm px-2 py-1.5 flex items-center gap-2">
          <p className="flex-1">
            Delete {app.name}? Its stored key is deleted, and steps that name it fail unless the deployment configures an
            App of this name. It stays on GitHub: delete it there to revoke its access.
            {(app.limits?.allow.length || app.limits?.deny.length) ? " Its limits stay for the next App of this name." : ""}
          </p>
          <button type="button" onClick={() => setConfirming(false)} className="px-2 py-0.5 rounded-sm bg-slate-800 text-slate-300 hover:bg-slate-700">Cancel</button>
          <button type="button" className="px-2 py-0.5 rounded-sm bg-red-700 text-white hover:bg-red-600"
            onClick={() => { setConfirming(false); void run("delete", async () => { await deleteGitHubApp(app.name); await onDeleted(); }); }}>
            Delete
          </button>
        </div>
      )}
      {app.limits !== undefined && (
        <GitHubAppLimitsEditor name={app.name} limits={app.limits} editable={editable} onSaved={onStored} />
      )}
      {editing && (
        <GitHubAppForm app={app} kmsAvailable={kmsAvailable} onCancel={() => setEditing(false)}
          onSaved={async (saved) => { await onStored(saved); setEditing(false); }} />
      )}
      <ErrorLine error={error} />
    </li>
  );
}

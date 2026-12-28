"use client";

import { useState } from "react";
import { ExternalLink, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { GithubIcon } from "@/components/GithubIcon";
import { getGitHubInstallUrl, refreshGitHubInstallation, removeGitHubInstallation } from "@/lib/api";
import type { GitHubInstallation } from "@/lib/types";
import { useGitHubInstallations } from "@/hooks/useGitHubIntegration";
import { ErrorLine, formatWhen } from "./IntegrationSettingsParts";

/** Where the browser goes for "Install on GitHub"; replaceable in tests. */
export const navigation = {
  assign(url: string) {
    window.location.assign(url);
  },
};

/**
 * The installations carrier acts on, and the button that adds one: GitHub's
 * install page opens, the org and repositories are picked there, and GitHub
 * sends the browser back to carrier, which stores the installation.
 */
export function GitHubInstallations({ canInstall }: { canInstall: boolean }) {
  const { installations, error: loadError, isLoading, reload } = useGitHubInstallations();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<number | null>(null);

  async function run(key: string, action: () => Promise<unknown>) {
    setBusy(key);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
    } finally {
      setBusy(null);
    }
  }

  const install = () => run("install", async () => navigation.assign(await getGitHubInstallUrl()));
  const refresh = (id: number) => run(`refresh-${id}`, async () => { await refreshGitHubInstallation(id); await reload(); });
  const remove = (id: number) => run(`remove-${id}`, async () => { await removeGitHubInstallation(id); await reload(); });

  return (
    <section className="space-y-2" aria-label="Installations">
      <div className="flex items-center gap-2">
        <span className="text-xs font-semibold text-white">Installations</span>
        <span className="flex-1" />
        <button onClick={() => void install()} disabled={!canInstall || busy !== null}
          title={canInstall ? undefined : "Save the App slug and webhook secret first"}
          className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-white text-slate-900 text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed">
          {busy === "install" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <GithubIcon className="w-3.5 h-3.5" />}
          Install on GitHub
        </button>
      </div>
      {isLoading ? (
        <p className="text-[11px] text-slate-500">Loading…</p>
      ) : loadError ? (
        <ErrorLine error={loadError instanceof Error ? loadError.message : "Could not load the installations"} />
      ) : installations.length === 0 ? (
        <p className="text-[11px] text-slate-500">
          No installation yet. Install on GitHub opens GitHub&apos;s install page; pick the organization and repositories there.
        </p>
      ) : (
        <ul className="divide-y divide-slate-800 border border-slate-800 rounded-lg">
          {installations.map((inst) => (
            <InstallationRow key={inst.installation_id} inst={inst} busy={busy}
              confirming={confirm === inst.installation_id}
              onRefresh={() => void refresh(inst.installation_id)}
              onRemove={() => setConfirm(inst.installation_id)}
              onCancel={() => setConfirm(null)}
              onConfirm={() => { setConfirm(null); void remove(inst.installation_id); }} />
          ))}
        </ul>
      )}
      <ErrorLine error={error} />
    </section>
  );
}

function InstallationRow({ inst, busy, confirming, onRefresh, onRemove, onCancel, onConfirm }: {
  inst: GitHubInstallation;
  busy: string | null;
  confirming: boolean;
  onRefresh: () => void;
  onRemove: () => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const repos = inst.repository_selection === "all"
    ? "all repositories"
    : inst.repositories.length ? inst.repositories.join(", ") : "no repositories";
  const added = formatWhen(inst.created_at);
  return (
    <li className="px-3 py-2 space-y-1" data-testid={`github-installation-${inst.installation_id}`}>
      <div className="flex items-center gap-2">
        <span className="text-xs font-semibold text-slate-100">{inst.account || `#${inst.installation_id}`}</span>
        <span className="text-[10px] text-slate-500">{inst.account_type}</span>
        {inst.suspended && <span className="text-[10px] font-semibold text-amber-400">suspended</span>}
        <span className="flex-1" />
        {inst.html_url && (
          <a href={inst.html_url} target="_blank" rel="noreferrer" aria-label={`Manage ${inst.account} on GitHub`}
            title="Change repositories or uninstall on GitHub"
            className="p-1 rounded-sm hover:bg-slate-800 text-slate-400 hover:text-slate-100">
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        )}
        <button onClick={onRefresh} disabled={busy !== null} aria-label={`Refresh ${inst.account}`} title="Re-read from GitHub"
          className="p-1 rounded-sm hover:bg-slate-800 text-slate-400 hover:text-slate-100 disabled:opacity-40">
          <RefreshCw className={busy === `refresh-${inst.installation_id}` ? "w-3.5 h-3.5 animate-spin" : "w-3.5 h-3.5"} />
        </button>
        <button onClick={onRemove} disabled={busy !== null} aria-label={`Remove ${inst.account}`} title="Stop acting on this installation"
          className="p-1 rounded-sm hover:bg-slate-800 text-slate-400 hover:text-red-300 disabled:opacity-40">
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
      <p className="text-[11px] text-slate-400 font-mono wrap-break-word">{repos}</p>
      {(added || inst.created_by) && (
        <p className="text-[10px] text-slate-500">Connected{added ? ` ${added}` : ""}{inst.created_by ? ` by ${inst.created_by}` : ""}</p>
      )}
      {confirming && (
        <div className="text-[11px] text-slate-400 bg-red-950/20 border border-red-900/60 rounded-sm px-2 py-1.5 flex items-center gap-2">
          <p className="flex-1">Stop carrier acting on {inst.account}? Its events are ignored from now on. The App stays installed on GitHub: uninstall it there to revoke its access.</p>
          <button onClick={onCancel} className="px-2 py-0.5 rounded-sm bg-slate-800 text-slate-300 hover:bg-slate-700">Cancel</button>
          <button onClick={onConfirm} className="px-2 py-0.5 rounded-sm bg-red-700 text-white hover:bg-red-600">Remove</button>
        </div>
      )}
    </li>
  );
}

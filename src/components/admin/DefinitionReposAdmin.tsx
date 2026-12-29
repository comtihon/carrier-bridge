"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ArchiveRestore, CheckCircle2, ChevronDown, ChevronRight, Copy, KeyRound, Loader2, Pencil, Plus, RefreshCw, ShieldAlert, Trash2,
} from "lucide-react";
import { clsx } from "clsx";
import {
  createDefinitionRepo, definitionRepoWebhookUrl, deleteDefinitionRepo, listTeams, listUsers,
  rotateDefinitionRepoWebhookSecret, syncDefinitionRepo, updateDefinitionRepo,
  type CurrentUser, type DefinitionRepo, type DefinitionRepoWrite, type Team, type UserInfo,
} from "@/lib/api";
import { countsText, shortCommit, sourceOfTruthOf, TRUTH_LABEL } from "@/lib/definitionRepos";
import { useDefinitionRepos, useSourceOfTruthSupport } from "@/hooks/useDefinitionRepos";
import { formatLastSeen } from "./UsersAdmin";
import { DefinitionRepoForm } from "./DefinitionRepoForm";
import { useUnsavedGuard } from "../shell/unsavedChanges";
import { RepoSyncBadges, RepoSyncDetails } from "./RepoSyncDetails";
import { RestoreDialog } from "./RestoreDialog";

type Editing = { kind: "new" } | { kind: "edit"; repo: DefinitionRepo } | null;

/** A webhook secret to show once, with where to put it. */
interface ShownSecret {
  repoName: string;
  url: string;
  secret: string;
}

const STATE_LABEL: Record<string, string> = {
  never: "never synced",
  ok: "ok",
  error: "error",
  syncing: "syncing",
};

/**
 * Definition repositories, for super admins: git repositories whose agents,
 * workflows, runtime pools and runners carrier keeps in step with. List with
 * sync status and problems, add / edit / delete, sync now, rotate the webhook
 * secret (shown once).
 */
export function DefinitionReposAdmin({ me }: { me: CurrentUser | null }) {
  const { repos, error: loadError, isLoading, reload } = useDefinitionRepos();
  const withTruth = useSourceOfTruthSupport(repos, isLoading || !!loadError);
  const [teams, setTeams] = useState<Team[]>([]);
  const [users, setUsers] = useState<UserInfo[]>([]);
  const guard = useUnsavedGuard();
  const [editing, setEditing] = useState<Editing>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [secret, setSecret] = useState<ShownSecret | null>(null);

  useEffect(() => {
    // Only names for the list and pickers; the form still works without them.
    listTeams().then(setTeams, () => setTeams([]));
    listUsers().then(setUsers, () => setUsers([]));
  }, []);

  /** Run a change for one repository, then reload; the backend's refusal is shown as is. */
  const act = useCallback(async (id: string, change: () => Promise<unknown>) => {
    setError(null);
    setBusy(id);
    try {
      await change();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
    } finally {
      setBusy(null);
      await reload();
    }
  }, [reload]);

  const save = useCallback(async (payload: DefinitionRepoWrite) => {
    if (editing?.kind === "edit") {
      await updateDefinitionRepo(editing.repo.id, payload);
    } else {
      const created = await createDefinitionRepo(payload);
      setSecret({ repoName: created.name, url: definitionRepoWebhookUrl(created), secret: created.webhook_secret });
    }
    setEditing(null);
    await reload();
  }, [editing, reload]);

  const rotate = useCallback((repo: DefinitionRepo) => act(repo.id, async () => {
    const rotated = await rotateDefinitionRepoWebhookSecret(repo.id);
    setSecret({
      repoName: repo.name,
      url: rotated.webhook_url || definitionRepoWebhookUrl(repo),
      secret: rotated.webhook_secret,
    });
  }), [act]);

  const teamName = (id: string | null | undefined) => (id ? teams.find((t) => t.id === id)?.name ?? id : "");
  const userName = (sub: string | null | undefined) => {
    if (!sub) return "";
    if (sub === me?.sub) return "you";
    const u = users.find((x) => x.sub === sub);
    return u?.name || u?.email || sub;
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="flex items-center gap-2 px-4 py-2 border-b border-slate-800 shrink-0">
        <span className="flex-1" />
        <button onClick={() => reload()} title="Reload repositories" aria-label="Reload repositories"
          className="p-1.5 rounded-sm hover:bg-slate-800 text-slate-500 hover:text-slate-200">
          {isLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
        </button>
        <button onClick={() => { setEditing({ kind: "new" }); setSecret(null); }} disabled={editing !== null}
          className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold disabled:opacity-40">
          <Plus className="w-3 h-3" />Add repository
        </button>
      </div>

      <div className="flex-1 overflow-auto px-4 py-3 space-y-3">
        {secret && <WebhookSecretBox shown={secret} onDismiss={() => setSecret(null)} />}
        {editing && (
          <DefinitionRepoForm
            key={editing.kind === "edit" ? editing.repo.id : "new"}
            repo={editing.kind === "edit" ? editing.repo : null}
            meSub={me?.sub ?? null}
            teams={teams}
            users={users}
            withTruth={withTruth}
            onSave={save}
            onCancel={() => setEditing(null)}
          />
        )}
        {(error || loadError) && (
          <p role="alert" className="text-[11px] text-red-400 bg-red-950/30 border border-red-800 rounded-sm px-2 py-1">
            {error ?? loadError?.message}
          </p>
        )}
        {isLoading && repos.length === 0 ? (
          <p className="text-xs text-slate-500 text-center py-6">Loading…</p>
        ) : repos.length === 0 && !loadError ? (
          <p className="text-xs text-slate-500 text-center py-6">No definition repositories yet.</p>
        ) : repos.length > 0 && (
          <table className="w-full text-xs text-slate-300 border-collapse">
            <thead>
              <tr className="text-left text-[10px] uppercase tracking-wide text-slate-500 border-b border-slate-800">
                <th className="py-1.5 pr-2 font-semibold w-5"><span className="sr-only">Details</span></th>
                <th className="py-1.5 pr-3 font-semibold">Repository</th>
                <th className="py-1.5 pr-3 font-semibold">{withTruth ? "Source of truth" : "Mode"}</th>
                <th className="py-1.5 pr-3 font-semibold">Visibility</th>
                <th className="py-1.5 pr-3 font-semibold">Status</th>
                <th className="py-1.5 font-semibold"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {repos.map((r) => (
                <RepoRow key={r.id} repo={r} withTruth={withTruth} busy={busy === r.id}
                  visibilityText={r.visibility === "team" ? `team: ${teamName(r.team_id)}`
                    : r.visibility === "private" ? `private: ${userName(r.owner_id)}` : "public"}
                  onSync={() => act(r.id, () => syncDefinitionRepo(r.id))}
                  onEdit={() => guard(() => { setEditing({ kind: "edit", repo: r }); setSecret(null); })}
                  onDelete={(keepItems) => act(r.id, () => deleteDefinitionRepo(r.id, keepItems))}
                  onRotate={() => rotate(r)} onChanged={() => void reload()} />
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function StateBadge({ state }: { state: string }) {
  return (
    <span data-testid="repo-state" className={clsx("inline-flex items-center gap-1 px-1.5 rounded-sm border text-[10px]",
      state === "ok" ? "border-emerald-800 text-emerald-300"
        : state === "error" ? "border-red-800 text-red-300"
          : state === "syncing" ? "border-sky-800 text-sky-300"
            : "border-slate-700 text-slate-400")}>
      {state === "syncing" && <Loader2 className="w-2.5 h-2.5 animate-spin" aria-hidden />}
      {STATE_LABEL[state] ?? state}
    </span>
  );
}

function RepoRow({ repo, withTruth, busy, visibilityText, onSync, onEdit, onDelete, onRotate, onChanged }: {
  repo: DefinitionRepo;
  withTruth: boolean;
  busy: boolean;
  visibilityText: string;
  onSync: () => void;
  onEdit: () => void;
  onDelete: (keepItems: boolean) => void;
  onRotate: () => void;
  /** A conflict or a held deletion was decided. */
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [keepItems, setKeepItems] = useState(false);
  const [restoring, setRestoring] = useState(false);
  // Carrier writes to it: its items are carrier's own and stay without it.
  const exports = repo.mode === "backup" || repo.mode === "both";
  const status = repo.status ?? { state: "never" as const };
  const problems = status.problems ?? [];
  const counts = countsText(status.counts);
  const commit = shortCommit(status.commit);

  return (
    <>
      <tr className="border-b border-slate-800/70 align-top" data-testid={`repo-${repo.id}`}>
        <td className="py-2 pr-2">
          <button onClick={() => setOpen((v) => !v)} aria-expanded={open}
            aria-label={`${open ? "Hide" : "Show"} details of ${repo.name}`}
            className="p-0.5 rounded-sm hover:bg-slate-800 text-slate-500 hover:text-slate-200">
            {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          </button>
        </td>
        <td className="py-2 pr-3 min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="font-medium text-slate-200">{repo.name}</span>
            {repo.trusted && (
              <span title="May bring executable content and runners"
                className="inline-flex items-center gap-0.5 px-1 rounded-sm border border-amber-700/70 text-amber-300 text-[9px] uppercase tracking-wide">
                <ShieldAlert className="w-2.5 h-2.5" aria-hidden />trusted
              </span>
            )}
            {!repo.enabled && (
              <span className="px-1 rounded-sm border border-slate-700 text-slate-400 text-[9px] uppercase tracking-wide">disabled</span>
            )}
          </div>
          <div className="text-[11px] text-slate-400 font-mono break-all">{repo.url}</div>
          <div className="text-[10px] text-slate-500 font-mono">
            {repo.ref}{repo.path ? ` · ${repo.path}` : ""}
          </div>
        </td>
        <td className="py-2 pr-3 whitespace-nowrap">
          {!withTruth ? (repo.mode === "read_write" ? "read-write" : "read-only")
            : `${TRUTH_LABEL[sourceOfTruthOf(repo)]}${repo.mode === "read_write" ? ", edits only" : ""}`}
        </td>
        <td className="py-2 pr-3 whitespace-nowrap">{visibilityText}</td>
        <td className="py-2 pr-3">
          <div className="flex items-center gap-1.5 flex-wrap">
            <StateBadge state={status.state} />
            {commit && <span className="font-mono text-[10px] text-slate-400" title={status.commit ?? undefined}>{commit}</span>}
            {status.synced_at && (
              <span className="text-[10px] text-slate-500" title={status.synced_at}>{formatLastSeen(status.synced_at)}</span>
            )}
          </div>
          {counts && <div className="text-[10px] text-slate-400">{counts}</div>}
          {problems.length > 0 && (
            <button onClick={() => setOpen(true)} className="text-[10px] text-amber-300 hover:underline">
              {problems.length} problem{problems.length === 1 ? "" : "s"}
            </button>
          )}
          <RepoSyncBadges status={status} onOpen={() => setOpen(true)} />
        </td>
        <td className="py-2 text-right whitespace-nowrap">
          <button onClick={onSync} disabled={busy || !repo.enabled || status.state === "syncing"}
            title={repo.enabled ? "Sync now" : "Enable the repository to sync it"} aria-label={`Sync ${repo.name} now`}
            className="p-1 rounded-sm hover:bg-slate-800 text-slate-500 hover:text-emerald-300 disabled:opacity-40">
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
          </button>
          {repo.mode === "backup" && (
            <button onClick={() => setRestoring(true)} disabled={busy} title="Restore from this backup" aria-label={`Restore from ${repo.name}`}
              className="p-1 rounded-sm hover:bg-slate-800 text-slate-500 hover:text-emerald-300 disabled:opacity-40">
              <ArchiveRestore className="w-3.5 h-3.5" />
            </button>
          )}
          <button onClick={onEdit} disabled={busy} title="Edit" aria-label={`Edit ${repo.name}`}
            className="p-1 rounded-sm hover:bg-slate-800 text-slate-500 hover:text-slate-200 disabled:opacity-40">
            <Pencil className="w-3.5 h-3.5" />
          </button>
          <button onClick={() => { setKeepItems(false); setConfirming(true); }} disabled={busy}
            title="Delete" aria-label={`Delete ${repo.name}`}
            className="p-1 rounded-sm hover:bg-slate-800 text-slate-500 hover:text-red-400 disabled:opacity-40">
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          {restoring && (
            // The table cell must not lay out the dialog's text.
            <div className="text-left whitespace-normal">
              <RestoreDialog repo={repo} onRestored={onChanged} onClose={() => setRestoring(false)} />
            </div>
          )}
        </td>
      </tr>
      {confirming && (
        <tr>
          <td colSpan={6} className="pb-2">
            <div role="alertdialog" aria-label={`Delete ${repo.name}`}
              className="text-[11px] text-slate-400 bg-red-950/20 border border-red-900/60 rounded-sm px-2 py-1.5 space-y-1.5">
              <p>
                Delete <span className="text-slate-200">{repo.name}</span>?{" "}
                {exports ? "All items stay in carrier; changes are no longer saved to this repository. What is in git stays there."
                  : `Its agents, workflows${withTruth ? ", scripts" : ""} and pools are deleted and its runners revoked, unless you keep them.`}
              </p>
              {!exports && (
                <label className="flex items-center gap-1.5 text-slate-300">
                  <input type="checkbox" checked={keepItems} onChange={(e) => setKeepItems(e.target.checked)} />
                  Keep items (detach): they stay in carrier as ordinary items
                </label>
              )}
              <div className="flex gap-2 justify-end">
                <button onClick={() => setConfirming(false)} className="px-2 py-0.5 rounded-sm bg-slate-800 text-slate-300 hover:bg-slate-700">Cancel</button>
                <button onClick={() => { setConfirming(false); onDelete(keepItems); }}
                  className="px-2 py-0.5 rounded-sm bg-red-700 text-white hover:bg-red-600">Delete</button>
              </div>
            </div>
          </td>
        </tr>
      )}
      {open && (
        <tr>
          <td />
          <td colSpan={5} className="pb-3">
            <div className="space-y-2 text-[11px]" data-testid={`repo-details-${repo.id}`}>
              {status.error && (
                <p role="alert" className="text-red-300 bg-red-950/30 border border-red-800 rounded-sm px-2 py-1 whitespace-pre-wrap font-mono">
                  {status.error}
                </p>
              )}
              {problems.length > 0 ? (
                <div>
                  <p className="font-semibold text-slate-300">Problems</p>
                  <ul className="mt-1 space-y-0.5">
                    {problems.map((p, i) => (
                      <li key={`${p.path}-${i}`} className="font-mono text-[10px]">
                        <span className="text-amber-300">{p.path}</span>: <span className="text-slate-400">{p.error}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : !status.error && <p className="text-slate-500">No problems.</p>}
              <RepoSyncDetails repo={repo} onChanged={onChanged} />
              <div className="flex items-center gap-2 flex-wrap text-slate-400">
                <span>Webhook:</span>
                <code className="font-mono text-[10px] text-slate-300 break-all">{definitionRepoWebhookUrl(repo)}</code>
                <button onClick={onRotate} disabled={busy}
                  className="flex items-center gap-1 px-2 py-0.5 rounded-sm border border-slate-700 hover:bg-slate-800 text-slate-300 disabled:opacity-40">
                  <KeyRound className="w-3 h-3" />Rotate webhook secret
                </button>
              </div>
              <p className="text-[10px] text-slate-500">
                Polls every {repo.poll_interval_s}s · prune {repo.prune ? "on" : "off"} · auth {(repo.auth?.kind ?? "none").replace("_", " ")}
              </p>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" aria-label={`Copy ${label}`} title="Copy" onClick={() => {
      void navigator.clipboard?.writeText(value).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
    }} className="p-1 rounded-sm hover:bg-slate-800 text-slate-400 hover:text-slate-200 shrink-0">
      {copied ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
    </button>
  );
}

/** The webhook secret, shown once after creation or rotation, with the URL and how to use them. */
export function WebhookSecretBox({ shown, onDismiss }: { shown: ShownSecret; onDismiss: () => void }) {
  return (
    <div role="status" data-testid="webhook-secret-box"
      className="max-w-2xl rounded-xl border border-emerald-800/70 bg-emerald-950/20 p-3 space-y-2 text-[11px] text-slate-300">
      <p className="font-semibold text-emerald-300">
        Webhook secret for {shown.repoName}. Copy it now: it is not shown again.
      </p>
      <div className="flex items-center gap-1.5">
        <span className="w-16 shrink-0 text-slate-400">URL</span>
        <code className="flex-1 min-w-0 font-mono text-[10px] break-all bg-slate-900 border border-slate-800 rounded-sm px-2 py-1">{shown.url}</code>
        <CopyButton value={shown.url} label="webhook URL" />
      </div>
      <div className="flex items-center gap-1.5">
        <span className="w-16 shrink-0 text-slate-400">Secret</span>
        <code data-testid="webhook-secret" className="flex-1 min-w-0 font-mono text-[10px] break-all bg-slate-900 border border-slate-800 rounded-sm px-2 py-1">{shown.secret}</code>
        <CopyButton value={shown.secret} label="webhook secret" />
      </div>
      <ul className="list-disc pl-5 text-[10px] text-slate-400 space-y-0.5">
        <li>GitHub / Gitea / Forgejo: add a push webhook with this URL, content type JSON and this secret (signed as X-Hub-Signature-256).</li>
        <li>GitLab: add a push-events webhook with this URL and the secret as its token (sent as X-Gitlab-Token).</li>
        <li>Bitbucket: a push webhook with this URL and secret (X-Hub-Signature).</li>
      </ul>
      <button type="button" onClick={onDismiss}
        className="px-2 py-0.5 rounded-sm border border-slate-700 hover:bg-slate-800 text-slate-300">I have copied it</button>
    </div>
  );
}

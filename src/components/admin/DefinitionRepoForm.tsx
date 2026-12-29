"use client";

import React, { useId, useMemo, useState } from "react";
import { AlertTriangle, Loader2, Save } from "lucide-react";
import { clsx } from "clsx";
import type {
  DefinitionRepo, DefinitionRepoAuthKind, DefinitionRepoWrite, Team, UserInfo, Visibility,
} from "@/lib/api";
import type { SourceOfTruth } from "@/lib/types";
import {
  POLL_MAX_S, POLL_MIN_S, TRUTH_LABEL, newRepoDraft, repoDraftOf, repoPayload, storedSecretSet, validateRepoDraft,
  type RepoDraft, type RepoSecretDraft, type RepoSecretMode,
} from "@/lib/definitionRepos";
import { dsFieldCls, dsFieldMonoCls } from "../fieldStyles";
import { useUnsavedFlag } from "../shell/unsavedChanges";

const TRUTH_HELP: Record<SourceOfTruth, string> = {
  git: "Changes made in git come to carrier. Its items cannot be changed in carrier; duplicate one to customise it.",
  carrier:
    "Carrier saves every public and team agent, workflow and script to git after each change. " +
    "A change made in git is replaced, with a warning.",
  both:
    "Changes go both ways, items created in carrier included. An item changed on both sides is marked as a conflict; " +
    "nothing is overwritten until you choose.",
};

const MODE_HELP: Record<"read_only" | "read_write", string> = {
  read_only: "Items cannot be changed in carrier; duplicate one to customise it.",
  read_write: "Saving or deleting an agent or workflow in carrier commits and pushes the file to the branch first.",
};

const AUTH_LABEL: Record<DefinitionRepoAuthKind, string> = {
  none: "None", github_app: "GitHub App", token: "Token (HTTPS)", ssh: "SSH key",
};

const TRUST_WARNING =
  "A trusted repository may bring python and execute steps, docker and k8s agents, brain access and runners: " +
  "whoever can push to it can run code in carrier.";

/**
 * Add or edit a definition repository. Secrets are write-only: on edit an
 * empty secret field keeps the stored one (it is left out of the PUT), and
 * the field says whether one is set.
 */
export function DefinitionRepoForm({ repo, meSub, teams, users, withTruth = false, onSave, onCancel }: {
  /** Null: a new repository. */
  repo: DefinitionRepo | null;
  meSub: string | null;
  teams: Team[];
  users: UserInfo[];
  /** The backend knows "Source of truth"; otherwise the form asks for the mode as before. */
  withTruth?: boolean;
  onSave: (payload: DefinitionRepoWrite) => Promise<void>;
  onCancel: () => void;
}) {
  const isNew = repo === null;
  const [initial] = useState<RepoDraft>(() => (repo ? repoDraftOf(repo, meSub) : newRepoDraft(meSub)));
  const [draft, setDraft] = useState(initial);
  useUnsavedFlag(JSON.stringify(draft) !== JSON.stringify(initial));
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errors = useMemo(() => validateRepoDraft(draft, repo, withTruth), [draft, repo, withTruth]);
  const shown = touched ? errors : {};
  const set = <K extends keyof RepoDraft>(key: K, value: RepoDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (Object.keys(errors).length > 0) return;
    setSaving(true);
    setError(null);
    try {
      await onSave(repoPayload(draft, isNew, withTruth ? { existing: repo } : undefined));
    } catch (err) {
      // Keep the form as typed; the backend's message says what to fix.
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  // An owner the user list doesn't carry still shows by id.
  const ownerKnown = !draft.ownerId || users.some((u) => u.sub === draft.ownerId);

  return (
    <form onSubmit={submit} noValidate aria-label={isNew ? "Add repository" : `Edit repository ${repo.name}`}
      className="space-y-3 max-w-2xl rounded-xl border border-slate-800 bg-slate-900/40 p-4">
      <p className="text-sm font-semibold text-slate-100">{isNew ? "Add repository" : `Edit ${repo.name}`}</p>

      <div className="grid grid-cols-2 gap-3">
        <Row label="Name" error={shown.name}>
          {(id) => <input id={id} value={draft.name} onChange={(e) => set("name", e.target.value)} className={dsFieldCls} />}
        </Row>
        {isNew ? (
          <Row label="ID" hint="Lower-case slug, fixed once created." error={shown.id}>
            {(id) => <input id={id} value={draft.id} placeholder="shared-agents"
              onChange={(e) => set("id", e.target.value)} className={dsFieldMonoCls} />}
          </Row>
        ) : (
          <Row label="ID">
            {(id) => <input id={id} value={draft.id} readOnly disabled className={dsFieldMonoCls} />}
          </Row>
        )}
      </div>

      <Row label="URL" hint="https://host/path.git, ssh://git@host/path.git or git@host:path.git" error={shown.url}>
        {(id) => <input id={id} value={draft.url} placeholder="https://github.com/org/definitions.git"
          onChange={(e) => set("url", e.target.value)} className={dsFieldMonoCls} />}
      </Row>
      <div className="grid grid-cols-2 gap-3">
        <Row label="Ref" hint="Branch to follow. Tags and SHAs only for read-only repositories." error={shown.ref}>
          {(id) => <input id={id} value={draft.ref} onChange={(e) => set("ref", e.target.value)} className={dsFieldMonoCls} />}
        </Row>
        <Row label="Path" hint={`Folder holding agents/, workflows/, ${withTruth ? "scripts/, " : ""}pools/, runners/. Empty: the root.`} error={shown.path}>
          {(id) => <input id={id} value={draft.path} placeholder="carrier" onChange={(e) => set("path", e.target.value)} className={dsFieldMonoCls} />}
        </Row>
      </div>

      {withTruth ? (
        <fieldset className="space-y-1">
          <legend className="text-[11px] font-semibold text-slate-300">Source of truth</legend>
          <div className="flex gap-4">
            {(["git", "carrier", "both"] as const).map((t) => (
              <Radio key={t} name="source-of-truth" checked={draft.sourceOfTruth === t} onChange={() => set("sourceOfTruth", t)}
                label={TRUTH_LABEL[t]} />
            ))}
          </div>
          <p className="text-[10px] text-slate-500">{TRUTH_HELP[draft.sourceOfTruth]}</p>
          {repo?.mode === "read_write" && draft.sourceOfTruth === "both" && (
            <Check label="Send items created in carrier too" checked={draft.sendNewItems} onChange={(v) => set("sendNewItems", v)}
              hint="Until now this repository only gets edits of the items it brought. This cannot be set back to edits only." />
          )}
        </fieldset>
      ) : (
        <fieldset className="space-y-1">
          <legend className="text-[11px] font-semibold text-slate-300">Mode</legend>
          <div className="flex gap-4">
            <Radio name="mode" checked={draft.mode === "read_only"} onChange={() => set("mode", "read_only")} label="Read-only" />
            <Radio name="mode" checked={draft.mode === "read_write"} onChange={() => set("mode", "read_write")} label="Read-write" />
          </div>
          <p className="text-[10px] text-slate-500">{MODE_HELP[draft.mode === "read_write" ? "read_write" : "read_only"]}</p>
        </fieldset>
      )}

      <fieldset className="space-y-1">
        <legend className="text-[11px] font-semibold text-slate-300">Visibility of its items</legend>
        <div className="flex flex-wrap items-center gap-4">
          {(["public", "team", "private"] as Visibility[]).map((v) => (
            <Radio key={v} name="visibility" checked={draft.visibility === v} onChange={() => set("visibility", v)}
              label={v === "public" ? "Public" : v === "team" ? "Team" : "Private"} />
          ))}
        </div>
        {draft.visibility === "team" && (
          <Row label="Team" error={shown.teamId}>
            {(id) => (
              <select id={id} value={draft.teamId} onChange={(e) => set("teamId", e.target.value)} className={dsFieldCls}>
                <option value="">— select a team —</option>
                {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            )}
          </Row>
        )}
        {draft.visibility === "private" && (
          <Row label="Owner" error={shown.ownerId}>
            {(id) => (
              <select id={id} value={draft.ownerId} onChange={(e) => set("ownerId", e.target.value)} className={dsFieldCls}>
                <option value="">— select the owner —</option>
                {!ownerKnown && <option value={draft.ownerId}>{draft.ownerId === meSub ? "You" : draft.ownerId}</option>}
                {users.map((u) => (
                  <option key={u.sub} value={u.sub}>{u.name || u.email || u.sub}{u.sub === meSub ? " (you)" : ""}</option>
                ))}
              </select>
            )}
          </Row>
        )}
        {shown.visibility && <p className="text-[10px] text-red-400">{shown.visibility}</p>}
        <p className="text-[10px] text-slate-500">
          {!withTruth || draft.sourceOfTruth === "git" ? "Every item from the repository gets this visibility, whatever its file says."
            : draft.visibility === "team" ? "Only this team's items are saved to the repository."
              : "Public items and those of every team are saved to the repository; private ones never are."}
        </p>
      </fieldset>

      <div className="space-y-1.5">
        <Check label="Trusted" checked={draft.trusted} onChange={(v) => set("trusted", v)} />
        <p role="note" className={clsx("flex items-start gap-1.5 text-[10px] rounded-sm px-2 py-1 border",
          draft.trusted ? "text-amber-300 bg-amber-950/30 border-amber-800/60" : "text-slate-500 border-slate-800")}>
          <AlertTriangle className="w-3 h-3 shrink-0 mt-px" aria-hidden />{TRUST_WARNING}
        </p>
        <Check label="Prune" checked={draft.prune} onChange={(v) => set("prune", v)}
          hint="Delete an item (revoke a runner) when its file disappears. Off: detach it instead." />
        <Check label="Enabled" checked={draft.enabled} onChange={(v) => set("enabled", v)}
          hint="Off: no syncing; items stay as they are." />
      </div>

      <Row label="Poll interval (seconds)" hint={`${POLL_MIN_S}–${POLL_MAX_S}. A webhook makes carrier fetch at once.`} error={shown.pollInterval}>
        {(id) => <input id={id} type="number" min={POLL_MIN_S} max={POLL_MAX_S} value={draft.pollInterval}
          onChange={(e) => set("pollInterval", e.target.value)} className={clsx(dsFieldCls, "w-40!")} />}
      </Row>

      <fieldset className="space-y-2">
        <legend className="text-[11px] font-semibold text-slate-300">Authentication</legend>
        <div className="flex gap-4">
          {(["none", "github_app", "token", "ssh"] as DefinitionRepoAuthKind[]).map((k) => (
            <Radio key={k} name="auth" checked={draft.authKind === k} onChange={() => set("authKind", k)}
              label={AUTH_LABEL[k]} />
          ))}
        </div>
        {draft.authKind === "github_app" && (
          <p className="text-[10px] text-slate-500">
            The safest choice for GitHub: nothing secret is stored. Carrier&apos;s GitHub App gets a token for this repository
            only, for at most an hour. Its installation must include the repository, with the permission Contents
            {draft.sourceOfTruth === "git" && draft.mode !== "read_write" ? "." : " (read and write)."}
          </p>
        )}
        {draft.authKind === "token" && (
          <>
            <Row label="Username" hint="E.g. x-access-token (GitHub) or oauth2 (GitLab)." error={shown.username}>
              {(id) => <input id={id} value={draft.username} autoComplete="off"
                onChange={(e) => set("username", e.target.value)} className={dsFieldMonoCls} />}
            </Row>
            <SecretField label="Token" draft={draft.token} onChange={(d) => set("token", d)}
              stored={storedSecretSet(repo, "token")} error={shown.token} />
          </>
        )}
        {draft.authKind === "ssh" && (
          <>
            <SecretField label="Private key" multiline draft={draft.privateKey} onChange={(d) => set("privateKey", d)}
              stored={storedSecretSet(repo, "ssh")} error={shown.privateKey} />
            <Row label="known_hosts" hint="Host key line(s), e.g. from ssh-keyscan. Required: host keys are checked strictly."
              error={shown.knownHosts}>
              {(id) => <textarea id={id} rows={3} value={draft.knownHosts} spellCheck={false}
                onChange={(e) => set("knownHosts", e.target.value)} className={clsx(dsFieldMonoCls, "resize-y")} />}
            </Row>
          </>
        )}
      </fieldset>

      {error && (
        <p role="alert" className="text-[11px] text-red-400 bg-red-950/30 border border-red-800 rounded-sm px-2 py-1 whitespace-pre-wrap">{error}</p>
      )}
      <div className="flex items-center gap-2">
        <button type="submit" disabled={saving}
          className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold disabled:opacity-40">
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
          {isNew ? "Add repository" : "Save"}
        </button>
        <button type="button" onClick={onCancel}
          className="px-3 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-300 text-xs font-semibold">
          Cancel
        </button>
        {touched && Object.keys(errors).length > 0 && (
          <span className="text-[11px] text-amber-400">Fix the marked fields.</span>
        )}
      </div>
    </form>
  );
}

function Row({ label, hint, error, children }: {
  label: string;
  hint?: string;
  error?: string;
  children: (id: string) => React.ReactNode;
}) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-[11px] font-semibold text-slate-300">{label}</label>
      {children(id)}
      {error
        ? <p className="text-[10px] text-red-400">{error}</p>
        : hint && <p className="text-[10px] text-slate-500">{hint}</p>}
    </div>
  );
}

function Radio({ name, label, checked, onChange }: { name: string; label: string; checked: boolean; onChange: () => void }) {
  return (
    <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
      <input type="radio" name={name} checked={checked} onChange={onChange} className="accent-emerald-500" />{label}
    </label>
  );
}

function Check({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div>
      <label className="flex items-center gap-1.5 text-xs text-slate-200 cursor-pointer">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="accent-emerald-500" />
        {label}
      </label>
      {hint && <p className="pl-5 text-[10px] text-slate-500">{hint}</p>}
    </div>
  );
}

const SECRET_MODES: { mode: RepoSecretMode; label: string }[] = [
  { mode: "value", label: "Type a value" },
  { mode: "secret_ref", label: "Secret Manager ref" },
  { mode: "from_config", label: "Config key" },
];

/** One write-only secret: how it is given, and the value, reference or key. */
function SecretField({ label, draft, onChange, stored, error, multiline }: {
  label: string;
  draft: RepoSecretDraft;
  onChange: (d: RepoSecretDraft) => void;
  /** The stored repository already holds this secret: empty = keep it. */
  stored: boolean;
  error?: string;
  multiline?: boolean;
}) {
  const id = useId();
  const name = useId();
  const placeholder = draft.mode === "secret_ref"
    ? "projects/<project>/secrets/<name>/versions/latest"
    : draft.mode === "from_config"
      ? "CONFIG_KEY_NAME"
      : stored ? "Leave empty to keep the stored value" : "";
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <label htmlFor={id} className="text-[11px] font-semibold text-slate-300">{label}</label>
        <span className="text-[10px] text-slate-500" data-testid={`secret-state-${label}`}>
          {stored ? "(set — empty keeps it)" : "(not set)"}
        </span>
      </div>
      <div role="radiogroup" aria-label={`${label} source`} className="flex gap-3">
        {SECRET_MODES.map(({ mode, label: modeLabel }) => (
          <Radio key={mode} name={name} label={modeLabel} checked={draft.mode === mode}
            onChange={() => onChange({ mode, text: "" })} />
        ))}
      </div>
      {draft.mode === "value" && multiline ? (
        <textarea id={id} rows={4} value={draft.text} spellCheck={false} autoComplete="off" placeholder={placeholder}
          onChange={(e) => onChange({ ...draft, text: e.target.value })}
          className={clsx(dsFieldMonoCls, "resize-y [-webkit-text-security:disc]")} />
      ) : (
        <input id={id} type={draft.mode === "value" ? "password" : "text"} autoComplete="new-password"
          value={draft.text} placeholder={placeholder}
          onChange={(e) => onChange({ ...draft, text: e.target.value })} className={dsFieldMonoCls} />
      )}
      {error && <p className="text-[10px] text-red-400">{error}</p>}
      {draft.mode !== "value" && (
        <p className="text-[10px] text-slate-500">
          {draft.mode === "secret_ref" ? "A Secret Manager reference" : "A backend config value"} bound to the repository&apos;s
          host in SECRET_HOST_BINDINGS.
        </p>
      )}
    </div>
  );
}

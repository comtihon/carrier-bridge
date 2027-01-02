"use client";

import { useCallback, useEffect, useState, type ChangeEvent, type ReactNode } from "react";
import { Brain, CheckCircle2, Info, Users, XCircle } from "lucide-react";
import {
  aggregateBrains, deleteGbrainSettings, deleteTeamGbrainSettings, getGbrainSettings, getTeamGbrainSettings,
  listTeams, saveGbrainSettings, saveTeamGbrainSettings,
  type BrainsOverview, type GbrainSettings, type GbrainSettingsUpdate, type Team, type TeamGbrainSettings,
} from "@/lib/api";
import { dsFieldCls, dsFieldMonoCls } from "../fieldStyles";
import { refreshBrainHealth, useBrainsOverview } from "../BrainAccess";
import {
  emptySecretDraft, ErrorLine, Field, formatWhen, hostOf, LoadError, LoadingState, needsReentry,
  OverrideActions, SecretFieldEditor, secretDraftDirty, secretInputOf, SourceNote, StatusPill,
  type SecretDraft,
} from "./IntegrationSettingsParts";
import { GbrainServerJobs } from "./GbrainServerJobs";
import { IntegrationDefaultWorkflows } from "./IntegrationDefaultWorkflows";
import { authDraftDirty, authDraftOf, authProblem, authUpdateOf, GbrainAuthEditor, type GbrainAuthDraft } from "./GbrainAuthEditor";

interface Draft {
  url: string;
  toolPrefix: string;
  writeNamespace: string;
  timeout: string;
}

function draftOf(s: GbrainSettings): Draft {
  return {
    url: s.url || "",
    toolPrefix: s.tool_prefix || "",
    writeNamespace: s.write_namespace || "carrier",
    timeout: String(s.timeout_seconds ?? 15),
  };
}

/** Mirrors the backend rule, to say so before saving: http only for allowlisted internal hosts. */
export function gbrainUrlProblem(url: string, allowedInternal: string[]): string | null {
  const raw = url.trim();
  if (!raw) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return "Not a valid URL.";
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return "Use an https:// (or allowed http://) URL.";
  if (u.username || u.password || u.search || u.hash) {
    return "No credentials, query or fragment in the URL — put the key in the API key field.";
  }
  if (u.protocol === "http:") {
    const host = u.hostname.toLowerCase();
    const allowed = allowedInternal.some((p) => {
      const pat = p.trim().toLowerCase().replace(/^\*?\./, "");
      return pat && (host === pat || host.endsWith(`.${pat}`));
    });
    if (!allowed) {
      return `http:// is allowed only for hosts in EGRESS_ALLOWED_INTERNAL_HOSTS${
        allowedInternal.length ? ` (${allowedInternal.join(", ")})` : " (none set)"}; use https://.`;
    }
  }
  return null;
}

/**
 * The brain status and configuration page. Everyone sees the status of every
 * brain they can reach; super admins (`canConfigure`) also configure the
 * default brain and each team's own.
 */
export function GbrainAdmin({ canConfigure = true, onOpenWorkflow }: {
  canConfigure?: boolean;
  /** Open one of the default workflows in the editor. */
  onOpenWorkflow?: (id: string) => void;
}) {
  const overview = useBrainsOverview();
  const configure = canConfigure || overview?.can_configure === true;
  return (
    <div className="flex-1 overflow-y-auto px-4 py-3 space-y-6 max-w-2xl">
      <BrainStatusList overview={overview} />
      {configure && (
        <>
          <section className="space-y-3" aria-label="Default brain">
            <h2 className="text-xs font-bold uppercase tracking-wide text-slate-400">Default brain</h2>
            <GbrainConfigEditor
              load={getGbrainSettings}
              save={saveGbrainSettings}
              remove={deleteGbrainSettings}
              title="gbrain"
              envVars="Helm values / GBRAIN_*"
              removeConsequence="agents lose their shared memory tools."
              testPrefix="gbrain"
            />
          </section>
          {!overview?.legacy && <TeamBrains />}
          {/* Seeded once a brain is connected; only integration admins get here. */}
          {overview && overview.brains.length > 0 && (
            <>
              <GbrainServerJobs overview={overview} />
              <GbrainDefaultWorkflows overview={overview} onOpenWorkflow={onOpenWorkflow} />
            </>
          )}
        </>
      )}
    </div>
  );
}

/**
 * The default workflows of every brain the admin can see: the global brain's
 * (if configured) and each team brain's. Each brain loads on its own, so one
 * that answers 409 (not configured) does not hide the others.
 */
export function GbrainDefaultWorkflows({ overview, onOpenWorkflow }: {
  overview: BrainsOverview;
  onOpenWorkflow?: (id: string) => void;
}) {
  const global = overview.brains.some((b) => b.scope === "global");
  const teams = overview.brains.filter((b) => b.scope === "team" && b.team_id);
  return (
    <section className="space-y-4" aria-label="gbrain default workflows" data-testid="gbrain-default-workflows-all">
      <div className="space-y-1">
        <h2 className="text-xs font-bold uppercase tracking-wide text-slate-400">Default workflows</h2>
        <p className="text-[11px] text-slate-400 leading-relaxed">
          carrier runs gbrain&apos;s scheduled and triggered work as these workflows, one set per brain. They were
          created switched off when the brain was first connected; switch on the ones you want. Edit them freely, or
          duplicate one to keep a version that &quot;Recreate&quot; never resets.
        </p>
      </div>
      {global && (
        <IntegrationDefaultWorkflows integration="gbrain" onOpenWorkflow={onOpenWorkflow} title="Global brain" />
      )}
      {teams.map((b) => (
        <IntegrationDefaultWorkflows key={b.id} integration="gbrain" teamId={b.team_id}
          onOpenWorkflow={onOpenWorkflow} title={`Team brain: ${b.team_name ?? b.name}`} />
      ))}
    </section>
  );
}

/** Every brain the caller can reach, one row each. */
export function BrainStatusList({ overview }: { overview: BrainsOverview | null }) {
  if (overview === null) return <p className="text-[11px] text-slate-500">Checking the brains…</p>;
  const aggregate = aggregateBrains(overview);
  return (
    <section className="space-y-2" aria-label="Brain status" data-testid="brain-status-list" data-status={aggregate}>
      <div className="flex items-center gap-2">
        <Brain className="w-4 h-4 text-slate-200" />
        <span className="text-sm font-semibold text-white">Brains</span>
      </div>
      {overview.unknown ? (
        <p className="text-[11px] text-slate-500">The backend did not answer: brain status unknown.</p>
      ) : overview.brains.length === 0 ? (
        <p className="text-[11px] text-slate-500">No brain is configured: agents get no shared memory tools.</p>
      ) : (
        <ul className="divide-y divide-slate-800 border border-slate-800 rounded-lg">
          {overview.brains.map((b) => (
            <li key={b.id} data-testid={`brain-row-${b.id}`} data-status={b.status} className="flex items-center gap-2 px-3 py-2">
              {b.status === "ok"
                ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                : <XCircle className="w-3.5 h-3.5 text-red-400 shrink-0" />}
              <span className="text-xs font-semibold text-slate-200">{b.name}</span>
              <span className="text-[10px] text-slate-500">{b.scope === "team" ? "team brain" : "default brain"}</span>
              {b.write_namespace && <span className="text-[10px] font-mono text-slate-500">writes {b.write_namespace}/</span>}
              <span className="flex-1" />
              <span className={b.status === "ok" ? "text-[11px] text-emerald-400" : "text-[11px] text-red-400"}>
                {b.status === "ok" ? "Connected" : `Unavailable${b.detail ? ` — ${b.detail}` : ""}`}
              </span>
            </li>
          ))}
        </ul>
      )}
      {!overview.legacy && overview.brains.length > 0 && (
        <p className="text-[10px] text-slate-500">
          A team without a brain of its own uses the default brain.
        </p>
      )}
    </section>
  );
}

/** Super admins: pick a team, then give it a brain of its own (or see that it inherits the default one). */
function TeamBrains() {
  const [teams, setTeams] = useState<Team[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [teamId, setTeamId] = useState("");

  useEffect(() => {
    let cancelled = false;
    listTeams()
      .then((t) => {
        if (cancelled) return;
        setTeams(t);
        setTeamId((cur) => cur || t[0]?.id || "");
      })
      .catch((err) => { if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load the teams"); });
    return () => { cancelled = true; };
  }, []);

  return (
    <section className="space-y-3" aria-label="Team brains" data-testid="team-brains">
      <h2 className="text-xs font-bold uppercase tracking-wide text-slate-400">Team brains</h2>
      <p className="text-[11px] text-slate-400 leading-relaxed">
        A team&apos;s workflows use its own brain when it has one: agents of a team workflow read and write through
        that team&apos;s gbrain key. Without one they use the default brain.
      </p>
      {error ? <ErrorLine error={error} />
        : teams === null ? <p className="text-[11px] text-slate-500">Loading the teams…</p>
        : teams.length === 0 ? <p className="text-[11px] text-slate-500">No teams yet — create them in the Teams panel.</p>
        : (
          <>
            <Field label="Team">
              <select aria-label="Team" value={teamId} onChange={(e) => setTeamId(e.target.value)} className={dsFieldCls}>
                {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </Field>
            {teamId && (
              <GbrainConfigEditor
                key={teamId}
                load={() => getTeamGbrainSettings(teamId)}
                save={(u) => saveTeamGbrainSettings(teamId, u)}
                remove={() => deleteTeamGbrainSettings(teamId)}
                title={teams.find((t) => t.id === teamId)?.name ?? "Team"}
                envVars="GBRAIN_TEAMS"
                removeConsequence="the team's workflows use the default brain again."
                testPrefix="team-gbrain"
                hideDeploymentOnly
              />
            )}
          </>
        )}
    </section>
  );
}

function isTeamSettings(s: GbrainSettings): s is TeamGbrainSettings {
  return "inherits_global" in s;
}

/**
 * One gbrain configuration (the default brain's or a team's) as a super admin
 * edits it. Shows the configuration in effect — the deployment's or the one
 * stored here — never the API key. Saving stores an override that takes
 * effect at once; reverting deletes it. The operator's write-prefix allowlist
 * and the grant signing key stay deployment-only and are shown for context.
 */
export function GbrainConfigEditor({
  load, save: saveSettings, remove, title, envVars, removeConsequence, testPrefix, hideDeploymentOnly = false,
}: {
  load: () => Promise<GbrainSettings>;
  save: (update: GbrainSettingsUpdate) => Promise<GbrainSettings>;
  remove: () => Promise<void>;
  title: ReactNode;
  envVars: string;
  removeConsequence: string;
  testPrefix: string;
  hideDeploymentOnly?: boolean;
}) {
  const [settings, setSettings] = useState<GbrainSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>({ url: "", toolPrefix: "", writeNamespace: "carrier", timeout: "15" });
  const [apiKey, setApiKey] = useState<SecretDraft>({ mode: "value", text: "" });
  const [auth, setAuth] = useState<GbrainAuthDraft | null>(null);
  const [wake, setWake] = useState<SecretDraft>({ mode: "value", text: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const adopt = useCallback((s: GbrainSettings) => {
    setSettings(s);
    setDraft(draftOf(s));
    setApiKey(emptySecretDraft(s.api_key, s.kms_available));
    setAuth(authDraftOf(s));
    setWake(emptySecretDraft(s.wake_secret ?? null, s.kms_available));
  }, []);

  useEffect(() => {
    let cancelled = false;
    load()
      .then((s) => { if (!cancelled) adopt(s); })
      .catch((err) => { if (!cancelled) setLoadError(err instanceof Error ? err.message : "Failed to load the gbrain settings"); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
    // `load` is a fresh closure on every render of the parent; the editor is keyed by what it edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adopt]);

  if (loading) return <LoadingState />;
  if (loadError || !settings) return <LoadError title="Could not load the gbrain settings" error={loadError} />;

  const base = draftOf(settings);
  const dirty = draft.url !== base.url || draft.toolPrefix !== base.toolPrefix
    || draft.writeNamespace !== base.writeNamespace || draft.timeout !== base.timeout
    || secretDraftDirty(apiKey)
    || (auth !== null && authDraftDirty(settings, auth)) || secretDraftDirty(wake);
  const urlProblem = gbrainUrlProblem(draft.url, settings.allowed_internal_hosts);
  const hostChanged = settings.source === "ui" && hostOf(draft.url) !== hostOf(settings.url);
  const usesClient = auth?.type === "client_credentials";
  // With client credentials the static key is optional (kept for brains not switched over).
  const keyMissing = !usesClient && needsReentry(settings.source, settings.api_key, apiKey);
  const authBlocked = auth !== null && authDraftDirty(settings, auth) ? authProblem(settings, auth) : null;
  const timeout = Number(draft.timeout);
  const timeoutOk = Number.isFinite(timeout) && timeout >= 1 && timeout <= 120;
  const canSave = !!draft.url.trim() && !urlProblem && !keyMissing && timeoutOk && !authBlocked;
  const inherits = isTeamSettings(settings) && settings.inherits_global;

  async function save() {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const update: GbrainSettingsUpdate = {
        url: draft.url.trim(),
        tool_prefix: draft.toolPrefix.trim(),
        write_namespace: draft.writeNamespace.trim(),
        timeout_seconds: timeout,
      };
      const key = secretInputOf(apiKey);
      if (key) update.api_key = key;
      const authUpdate = auth && settings ? authUpdateOf(settings, auth) : undefined;
      if (authUpdate) update.auth = authUpdate;
      const wakeSecret = secretInputOf(wake);
      if (wakeSecret) update.wake_secret = wakeSecret;
      adopt(await saveSettings(update));
      await refreshBrainHealth();
      setNotice("Saved — in effect now.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function revert() {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const envConfigured = settings?.env_configured;
      await remove();
      adopt(await load());
      await refreshBrainHealth();
      setNotice(envConfigured ? "Reverted to the deployment's configuration." : "gbrain integration removed.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Remove failed");
    } finally {
      setSaving(false);
    }
  }

  const updated = formatWhen(settings.updated_at);
  const set = (k: keyof Draft) => (e: ChangeEvent<HTMLInputElement>) => setDraft((d) => ({ ...d, [k]: e.target.value }));

  return (
    <div className="space-y-4" data-testid={`${testPrefix}-editor`}>
      <div className="flex items-center gap-2">
        <Brain className="w-4 h-4 text-slate-200" />
        <span className="text-sm font-semibold text-white">{title}</span>
        {!inherits && <StatusPill status={settings.status} detail={settings.detail} testId={`${testPrefix}-status`} />}
        {settings.source === "ui" && (updated || settings.updated_by) && (
          <span className="text-[11px] text-slate-500">
            Last changed{updated ? ` ${updated}` : ""}{settings.updated_by ? ` by ${settings.updated_by}` : ""}
          </span>
        )}
      </div>

      {!hideDeploymentOnly && (
        <p className="text-[11px] text-slate-400 leading-relaxed">
          The company&apos;s shared memory: agents with <span className="text-slate-200">brain access</span> read from it
          (and, when allowed, write to it) through carrier, which calls gbrain with the API key below. Agents never see
          the key.
        </p>
      )}

      {inherits ? (
        <p role="note" data-testid={`${testPrefix}-inherits`}
          className="flex items-start gap-1.5 text-[11px] text-slate-300 bg-slate-800/60 border border-slate-700 rounded-sm px-2 py-1.5">
          <Users className="w-3.5 h-3.5 shrink-0 mt-px text-slate-400" />
          <span>This team inherits the default brain: it has no brain of its own. Save to give it one.</span>
        </p>
      ) : settings.source === "env" && isTeamSettings(settings) ? (
        <p role="note" data-testid={`${testPrefix}-source`}
          className="flex items-start gap-1.5 text-[11px] text-slate-300 bg-slate-800/60 border border-slate-700 rounded-sm px-2 py-1.5">
          <Info className="w-3.5 h-3.5 shrink-0 mt-px text-slate-400" />
          <span>
            This team&apos;s brain is configured by the deployment ({envVars}). Its key is not shown. Saving here overrides
            that configuration — enter the key again, it is never copied.
          </span>
        </p>
      ) : (
        <SourceNote name="gbrain" source={settings.source} envConfigured={settings.env_configured}
          envVars={envVars} testId={`${testPrefix}-source`} />
      )}

      <section className="space-y-3">
        <Field label="gbrain URL" hint={<>
          The MCP streamable-http endpoint, e.g. http://gbrain.gbrain.svc.cluster.local:3131/mcp in-cluster. http:// only
          for hosts in EGRESS_ALLOWED_INTERNAL_HOSTS{settings.allowed_internal_hosts.length
            ? ` (${settings.allowed_internal_hosts.join(", ")})` : " (none set on this backend)"}; https:// otherwise.
        </>}>
          <input type="url" value={draft.url} onChange={set("url")} aria-label="gbrain URL"
            placeholder="https://gbrain.example.com/mcp" className={dsFieldMonoCls} />
        </Field>
        {urlProblem && <p role="alert" data-testid={`${testPrefix}-url-problem`} className="text-[10px] text-amber-400 -mt-2">{urlProblem}</p>}
        <SecretFieldEditor
          label="API key"
          hint="A gbrain bearer (gbrain auth create <name> --scopes read,write --sources <write source>,<read sources>)."
          kind={settings.api_key}
          secretRef={settings.api_key_ref}
          draft={apiKey}
          onChange={setApiKey}
          kmsAvailable={settings.kms_available}
          kmsHint={`No key to encrypt secrets with on this backend (INTEGRATION_SECRET_LOCAL_KEY / INTEGRATION_SECRET_KMS_KEY / DATASOURCE_SECRET_KMS_KEY): typed values cannot be stored. Use a Secret Manager reference bound to the gbrain host in SECRET_HOST_BINDINGS, or the deployment (${envVars}).`}
          refPlaceholder="gbrain-api-key[#prop][@version]"
          mustReenter={(hostChanged && settings.api_key === "encrypted") || (dirty && keyMissing)}
          reentryReason={hostChanged && settings.api_key === "encrypted"
            ? "The gbrain host changed: re-enter the key (its ciphertext is bound to the old host)."
            : "Overriding the deployment's configuration: enter the API key too (or choose None) — deployment secrets are never copied."}
          allowClear
          testId={`${testPrefix}-api_key`}
        />
        <div className="grid grid-cols-3 gap-3">
          <Field label="Tool prefix" hint='"gbrain_" only behind an MCP gateway that adds it.'>
            <input type="text" value={draft.toolPrefix} onChange={set("toolPrefix")} aria-label="Tool prefix" className={dsFieldMonoCls} />
          </Field>
          <Field label="Write namespace" hint="Agent writes are stored under it.">
            <input type="text" value={draft.writeNamespace} onChange={set("writeNamespace")} aria-label="Write namespace" className={dsFieldMonoCls} />
          </Field>
          <Field label="Timeout (s)" hint="1–120 per call.">
            <input type="number" min={1} max={120} value={draft.timeout} onChange={set("timeout")} aria-label="Timeout" className={dsFieldMonoCls} />
          </Field>
        </div>
      </section>

      {auth && (
        <GbrainAuthEditor settings={settings} draft={auth} onChange={setAuth} wake={wake} onWakeChange={setWake}
          testPrefix={testPrefix} />
      )}

      {!hideDeploymentOnly && (
        <section className="text-[10px] text-slate-500 space-y-0.5" data-testid="gbrain-deployment-only">
          <p className="font-semibold text-slate-400">Set by the deployment only</p>
          <p>
            Extra write prefixes (GBRAIN_WRITE_PREFIXES_ALLOWED):{" "}
            <span className="font-mono text-slate-400">{settings.write_prefixes_allowed.length ? settings.write_prefixes_allowed.join(", ") : "none"}</span>
          </p>
          <p>
            Grant signing key (BRAIN_GRANT_SIGNING_KEY):{" "}
            {settings.grant_signing_key_set
              ? <span className="text-slate-400">set</span>
              : <span className="text-amber-400">not set — agents get no shared memory access</span>}
          </p>
        </section>
      )}

      {settings.editable && (
        <OverrideActions
          name="gbrain"
          source={settings.source}
          envConfigured={settings.env_configured}
          saving={saving}
          dirty={dirty}
          canSave={canSave}
          notice={notice}
          onSave={() => void save()}
          onRevert={revert}
          integration={hideDeploymentOnly ? undefined : "gbrain"}
          removeConsequence={removeConsequence}
        />
      )}
      <ErrorLine error={error} />
    </div>
  );
}

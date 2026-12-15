"use client";

import { useCallback, useEffect, useState, type ChangeEvent } from "react";
import { Brain } from "lucide-react";
import {
  deleteGbrainSettings, getGbrainSettings, saveGbrainSettings,
  type GbrainSettings, type GbrainSettingsUpdate,
} from "@/lib/api";
import { dsFieldMonoCls } from "../fieldStyles";
import { refreshBrainHealth } from "../BrainAccess";
import {
  emptySecretDraft, ErrorLine, Field, formatWhen, hostOf, LoadError, LoadingState, needsReentry,
  OverrideActions, SecretFieldEditor, secretDraftDirty, secretInputOf, SourceNote, StatusPill,
  type SecretDraft,
} from "./IntegrationSettingsParts";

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
 * Shared memory (gbrain) as a super admin configures it. Shows the
 * configuration in effect — the deployment's (GBRAIN_*) or the one stored
 * here — never the API key. Saving stores an override that takes effect at
 * once; reverting deletes it. The operator's write-prefix allowlist and the
 * grant signing key stay deployment-only and are shown for context.
 */
export function GbrainAdmin() {
  const [settings, setSettings] = useState<GbrainSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>({ url: "", toolPrefix: "", writeNamespace: "carrier", timeout: "15" });
  const [apiKey, setApiKey] = useState<SecretDraft>({ mode: "value", text: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const adopt = useCallback((s: GbrainSettings) => {
    setSettings(s);
    setDraft(draftOf(s));
    setApiKey(emptySecretDraft(s.api_key, s.kms_available));
  }, []);

  useEffect(() => {
    let cancelled = false;
    getGbrainSettings()
      .then((s) => { if (!cancelled) adopt(s); })
      .catch((err) => { if (!cancelled) setLoadError(err instanceof Error ? err.message : "Failed to load the gbrain settings"); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [adopt]);

  if (loading) return <LoadingState />;
  if (loadError || !settings) return <LoadError title="Could not load the gbrain settings" error={loadError} />;

  const base = draftOf(settings);
  const dirty = draft.url !== base.url || draft.toolPrefix !== base.toolPrefix
    || draft.writeNamespace !== base.writeNamespace || draft.timeout !== base.timeout
    || secretDraftDirty(apiKey);
  const urlProblem = gbrainUrlProblem(draft.url, settings.allowed_internal_hosts);
  const hostChanged = settings.source === "ui" && hostOf(draft.url) !== hostOf(settings.url);
  const keyMissing = needsReentry(settings.source, settings.api_key, apiKey);
  const timeout = Number(draft.timeout);
  const timeoutOk = Number.isFinite(timeout) && timeout >= 1 && timeout <= 120;
  const canSave = !!draft.url.trim() && !urlProblem && !keyMissing && timeoutOk;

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
      adopt(await saveGbrainSettings(update));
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
      await deleteGbrainSettings();
      adopt(await getGbrainSettings());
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
    <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4 max-w-2xl">
      <div className="flex items-center gap-2">
        <Brain className="w-4 h-4 text-slate-200" />
        <span className="text-sm font-semibold text-white">gbrain</span>
        <StatusPill status={settings.status} detail={settings.detail} testId="gbrain-status" />
        {settings.source === "ui" && (updated || settings.updated_by) && (
          <span className="text-[11px] text-slate-500">
            Last changed{updated ? ` ${updated}` : ""}{settings.updated_by ? ` by ${settings.updated_by}` : ""}
          </span>
        )}
      </div>

      <p className="text-[11px] text-slate-400 leading-relaxed">
        The company&apos;s shared memory: agents with <span className="text-slate-200">brain access</span> read from it
        (and, when allowed, write to it) through carrier, which calls gbrain with the API key below. Agents never see
        the key.
      </p>

      <SourceNote name="gbrain" source={settings.source} envConfigured={settings.env_configured}
        envVars="Helm values / GBRAIN_*" testId="gbrain-source" />

      <section className="space-y-3">
        <Field label="gbrain URL" hint={<>
          The MCP streamable-http endpoint, e.g. http://gbrain.gbrain.svc.cluster.local:3131/mcp in-cluster. http:// only
          for hosts in EGRESS_ALLOWED_INTERNAL_HOSTS{settings.allowed_internal_hosts.length
            ? ` (${settings.allowed_internal_hosts.join(", ")})` : " (none set on this backend)"}; https:// otherwise.
        </>}>
          <input type="url" value={draft.url} onChange={set("url")} aria-label="gbrain URL"
            placeholder="https://gbrain.example.com/mcp" className={dsFieldMonoCls} />
        </Field>
        {urlProblem && <p role="alert" data-testid="gbrain-url-problem" className="text-[10px] text-amber-400 -mt-2">{urlProblem}</p>}
        <SecretFieldEditor
          label="API key"
          hint="A gbrain bearer (gbrain auth create <name> --scopes read,write)."
          kind={settings.api_key}
          secretRef={settings.api_key_ref}
          draft={apiKey}
          onChange={setApiKey}
          kmsAvailable={settings.kms_available}
          kmsHint="No KMS key on this backend (INTEGRATION_SECRET_KMS_KEY / DATASOURCE_SECRET_KMS_KEY): typed values cannot be stored. Use a Secret Manager reference bound to the gbrain host in SECRET_HOST_BINDINGS, or the Helm values."
          refPlaceholder="gbrain-api-key[#prop][@version]"
          mustReenter={(hostChanged && settings.api_key === "encrypted") || (dirty && keyMissing)}
          reentryReason={hostChanged && settings.api_key === "encrypted"
            ? "The gbrain host changed: re-enter the key (its ciphertext is bound to the old host)."
            : "Overriding the deployment's configuration: enter the API key too (or choose None) — deployment secrets are never copied."}
          allowClear
          testId="gbrain-api_key"
        />
        <div className="grid grid-cols-3 gap-3">
          <Field label="Tool prefix" hint='"gbrain_" only behind the Airteam MCP gateway.'>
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
          onRevert={() => void revert()}
          removeConsequence="agents lose their shared memory tools."
        />
      )}
      <ErrorLine error={error} />
    </div>
  );
}

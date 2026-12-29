"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Copy } from "lucide-react";
import {
  deleteSentrySettings, getSentrySettings, saveSentrySettings,
  type SentrySettings, type SentrySettingsUpdate,
} from "@/lib/api";
import { dsFieldMonoCls } from "../fieldStyles";
import { refreshSentryHealth, SentryIcon } from "../SentryIntegration";
import {
  emptySecretDraft, ErrorLine, Field, formatWhen, hostOf, LoadError, LoadingState, needsReentry,
  OverrideActions, SecretFieldEditor, secretDraftDirty, secretInputOf, SourceNote, StatusPill,
  type SecretDraft,
} from "./IntegrationSettingsParts";
import { IntegrationDefaultWorkflows } from "./IntegrationDefaultWorkflows";

type SecretField = "auth_token" | "client_secret";

const DEFAULT_URL = "https://sentry.io";

const SECRET_META: Record<SecretField, { label: string; hint: string; refPlaceholder: string }> = {
  auth_token: {
    label: "Auth token",
    hint: "The internal integration's token. Scopes: event:read, event:write, project:read, org:read.",
    refPlaceholder: "sentry-auth-token[#prop][@version]",
  },
  client_secret: {
    label: "Client secret",
    hint: "The internal integration's client secret. Verifies Sentry-Hook-Signature on every webhook; without it the Sentry trigger is off.",
    refPlaceholder: "sentry-client-secret[#prop][@version]",
  },
};

/**
 * The Sentry integration as a super admin configures it. Shows the
 * configuration in effect — the deployment's (Helm / env) or the one stored
 * here — with secrets only as how they are held. Saving stores an override
 * used instead of the deployment's; reverting deletes it. Secrets go one way:
 * the backend encrypts a typed value (or stores a Secret Manager
 * reference) and never returns it. A blank secret field keeps what the
 * override stores.
 */
export function SentryAdmin({ onOpenWorkflow }: {
  /** Open a workflow in the editor (the default workflows' links). */
  onOpenWorkflow?: (id: string) => void;
} = {}) {
  const [settings, setSettings] = useState<SentrySettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [url, setUrl] = useState(DEFAULT_URL);
  const [org, setOrg] = useState("");
  const [secrets, setSecrets] = useState<Record<SecretField, SecretDraft>>({
    auth_token: { mode: "value", text: "" },
    client_secret: { mode: "value", text: "" },
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const adopt = useCallback((s: SentrySettings) => {
    setSettings(s);
    setUrl(s.url || DEFAULT_URL);
    setOrg(s.org || "");
    setSecrets({
      auth_token: emptySecretDraft(s.auth_token, s.kms_available),
      client_secret: emptySecretDraft(s.client_secret, s.kms_available),
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    getSentrySettings()
      .then((s) => { if (!cancelled) adopt(s); })
      .catch((err) => { if (!cancelled) setLoadError(err instanceof Error ? err.message : "Failed to load the Sentry settings"); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [adopt]);

  if (loading) return <LoadingState />;
  if (loadError || !settings) return <LoadError title="Could not load the Sentry settings" error={loadError} />;

  const hostChanged = settings.source === "ui" && hostOf(url) !== hostOf(settings.url);
  const dirty = url !== (settings.url || DEFAULT_URL) || org !== (settings.org || "")
    || secretDraftDirty(secrets.auth_token) || secretDraftDirty(secrets.client_secret);
  const missing = (field: SecretField) => needsReentry(settings.source, settings[field], secrets[field]);
  // An override needs an auth token; a first override of the deployment's
  // configuration needs every secret the deployment sets.
  const canSave = !missing("auth_token") && !missing("client_secret")
    && (settings.auth_token !== null || secretDraftDirty(secrets.auth_token));

  async function save() {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const update: SentrySettingsUpdate = { url: url.trim(), org: org.trim() };
      const token = secretInputOf(secrets.auth_token);
      const secret = secretInputOf(secrets.client_secret);
      if (token) update.auth_token = token;
      if (secret) update.client_secret = secret;
      adopt(await saveSentrySettings(update));
      await refreshSentryHealth();
      setNotice("Saved.");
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
      await deleteSentrySettings();
      adopt(await getSentrySettings());
      await refreshSentryHealth();
      setNotice(envConfigured ? "Reverted to the deployment's configuration." : "Sentry integration removed.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Remove failed");
    } finally {
      setSaving(false);
    }
  }

  const updated = formatWhen(settings.updated_at);

  return (
    <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4 max-w-2xl">
      <div className="flex items-center gap-2">
        <SentryIcon className="w-4 h-4 text-slate-200" />
        <span className="text-sm font-semibold text-white">Sentry</span>
        <StatusPill status={settings.status} detail={settings.detail} testId="sentry-status" />
        {settings.source === "ui" && (updated || settings.updated_by) && (
          <span className="text-[11px] text-slate-500">
            Last changed{updated ? ` ${updated}` : ""}{settings.updated_by ? ` by ${settings.updated_by}` : ""}
          </span>
        )}
      </div>

      <p className="text-[11px] text-slate-400 leading-relaxed">
        Connects carrier to a Sentry <span className="text-slate-200">internal integration</span> (Sentry → Settings →
        Developer Settings → Custom Integrations). Workflows then get a <span className="text-slate-200">Sentry Issue</span>
        {" "}trigger and a <span className="text-slate-200">Sentry Action</span> node. A DSN is not enough: it can only send
        events, not read or change issues.
      </p>

      <SourceNote name="Sentry" source={settings.source} envConfigured={settings.env_configured}
        envVars="Helm values / SENTRY_*" testId="sentry-source" />

      <section className="space-y-3">
        <Field label="Sentry URL" hint="https://sentry.io, https://de.sentry.io for the EU region, or your self-hosted Sentry.">
          <input type="url" value={url} onChange={(e) => setUrl(e.target.value)}
            aria-label="Sentry URL" className={dsFieldMonoCls} />
        </Field>
        <Field label="Organization slug">
          <input type="text" value={org} onChange={(e) => setOrg(e.target.value)}
            aria-label="Organization slug" placeholder="acme" className={dsFieldMonoCls} />
        </Field>
        {(["auth_token", "client_secret"] as const).map((field) => (
          <SecretFieldEditor
            key={field}
            label={SECRET_META[field].label}
            hint={SECRET_META[field].hint}
            kind={settings[field]}
            secretRef={field === "auth_token" ? settings.auth_token_ref : settings.client_secret_ref}
            draft={secrets[field]}
            onChange={(d) => setSecrets((prev) => ({ ...prev, [field]: d }))}
            kmsAvailable={settings.kms_available}
            kmsHint="No key to encrypt secrets with on this backend (INTEGRATION_SECRET_LOCAL_KEY / SENTRY_SECRET_KMS_KEY / INTEGRATION_SECRET_KMS_KEY / DATASOURCE_SECRET_KMS_KEY): typed values cannot be stored. Use a Secret Manager reference bound to the Sentry host in SECRET_HOST_BINDINGS, or the Helm values."
            refPlaceholder={SECRET_META[field].refPlaceholder}
            mustReenter={(hostChanged && settings[field] === "encrypted") || (dirty && missing(field))}
            reentryReason={hostChanged && settings[field] === "encrypted"
              ? "The Sentry host changed: re-enter this secret (its ciphertext is bound to the old host)."
              : "Overriding the deployment's configuration: enter this secret too (deployment secrets are never copied)."}
            allowClear={field === "client_secret"}
            testId={`sentry-${field}`}
          />
        ))}
        <Field label="Webhook URL" hint={'Paste into the integration\'s Webhook URL and subscribe to "issue". Alert rules may also send to it.'}>
          <div className="flex items-center gap-1.5">
            <input type="text" readOnly value={settings.webhook_url} aria-label="Webhook URL" className={dsFieldMonoCls} />
            <button type="button" title="Copy" onClick={() => {
              void navigator.clipboard?.writeText(settings.webhook_url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
            }} className="p-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-300">
              {copied ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          </div>
        </Field>
      </section>

      {settings.editable && (
        <OverrideActions
          name="Sentry"
          source={settings.source}
          envConfigured={settings.env_configured}
          saving={saving}
          dirty={dirty}
          canSave={canSave}
          notice={notice}
          onSave={() => void save()}
          onRevert={revert}
          integration="sentry"
          removeConsequence="Sentry triggers stop firing and Sentry Action steps fail."
        />
      )}
      <ErrorLine error={error} />

      {settings.status !== "not_configured" && (
        <IntegrationDefaultWorkflows integration="sentry" onOpenWorkflow={onOpenWorkflow} />
      )}
    </div>
  );
}

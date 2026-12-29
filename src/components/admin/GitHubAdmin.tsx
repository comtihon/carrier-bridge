"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Copy, Loader2, PlugZap } from "lucide-react";
import { GithubIcon } from "@/components/GithubIcon";
import { deleteGitHubSettings, saveGitHubSettings, testGitHubConnection } from "@/lib/api";
import { parseGitHubSetupHash, setupMessage, type GitHubSetupStatus } from "@/lib/githubIntegration";
import type { GitHubSettings, GitHubSettingsUpdate } from "@/lib/types";
import { useGitHubSettings, useReloadGitHubPolicy } from "@/hooks/useGitHubIntegration";
import { dsFieldMonoCls } from "../fieldStyles";
import {
  emptySecretDraft, ErrorLine, Field, formatWhen, hostOf, LoadError, LoadingState, needsReentry,
  OverrideActions, SecretFieldEditor, secretDraftDirty, secretInputOf, SourceNote, StatusPill,
  type SecretDraft,
} from "./IntegrationSettingsParts";
import { GitHubApps } from "./GitHubApps";
import { GitHubCreateApp } from "./GitHubCreateApp";
import { GitHubInstallations } from "./GitHubInstallations";
import { GitHubRulesEditor } from "./GitHubRulesEditor";
import { IntegrationSetups } from "./IntegrationSetups";

type SecretField = "private_key" | "webhook_secret" | "client_secret";
type PlainField = "app_id" | "app_slug" | "kms_key_version" | "client_id" | "api_url" | "web_url";

const SECRET_META: Record<SecretField, { label: string; hint: string; refPlaceholder: string; allowClear: boolean }> = {
  private_key: {
    label: "Private key (PEM)",
    hint: "Only when the App key is not in Cloud KMS. Paste the whole .pem; it is stored encrypted.",
    refPlaceholder: "github-app-private-key[#prop][@version]",
    allowClear: true,
  },
  webhook_secret: {
    label: "Webhook secret",
    hint: "The App's webhook secret. Verifies X-Hub-Signature-256 on every event and signs the install link; without it events are refused.",
    refPlaceholder: "github-app-webhook-secret[#prop][@version]",
    allowClear: true,
  },
  client_secret: {
    label: "Client secret (optional)",
    hint: "With the client ID, the setup callback also checks that the installing user can see the installation.",
    refPlaceholder: "github-app-client-secret[#prop][@version]",
    allowClear: true,
  },
};

const PLAIN_META: Record<PlainField, { label: string; hint?: string; placeholder?: string }> = {
  app_id: { label: "App ID", hint: "On the App's settings page (GitHub → Settings → Developer settings → GitHub Apps).", placeholder: "123456" },
  app_slug: { label: "App slug", hint: "The last part of https://github.com/apps/<slug>.", placeholder: "acme-carrier" },
  kms_key_version: {
    label: "KMS key version",
    hint: "Cloud KMS key version holding the App's private key (RSA_SIGN_PKCS1_2048_SHA256): the key never reaches carrier. Leave empty to paste the key instead.",
    placeholder: "projects/<p>/locations/<l>/keyRings/<r>/cryptoKeys/<k>/cryptoKeyVersions/1",
  },
  client_id: { label: "Client ID (optional)", placeholder: "Iv1.…" },
  api_url: { label: "API URL", hint: "https://api.github.com, or https://<host>/api/v3 for GitHub Enterprise Server." },
  web_url: { label: "Web URL", hint: "Where the install page lives: https://github.com, or your GitHub Enterprise host." },
};

const PLAIN_FIELDS = Object.keys(PLAIN_META) as PlainField[];
const SECRET_FIELDS = Object.keys(SECRET_META) as SecretField[];

/** Where GitHub's setup redirect lands: `<UI>/#github-setup-<status>`. */
export function useGitHubSetupDeepLink(onOpen: (status: GitHubSetupStatus) => void) {
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;
  useEffect(() => {
    const check = () => {
      const status = parseGitHubSetupHash(window.location.hash);
      if (!status) return;
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      onOpenRef.current(status);
    };
    check();
    window.addEventListener("hashchange", check);
    return () => window.removeEventListener("hashchange", check);
  }, []);
}

function CopyField({ label, value, hint }: { label: string; value: string; hint: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Field label={label} hint={hint}>
      <div className="flex items-center gap-1.5">
        <input type="text" readOnly value={value} aria-label={label} className={dsFieldMonoCls} />
        <button type="button" aria-label={`Copy ${label}`} title="Copy" onClick={() => {
          void navigator.clipboard?.writeText(value).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
        }} className="p-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-300">
          {copied ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
        </button>
      </div>
    </Field>
  );
}

/**
 * The GitHub integration as a super admin configures it, like the Sentry
 * screen: the App settings in effect (secrets only as how they are held),
 * then the installations ("Install on GitHub") and the routing rules.
 */
export function GitHubAdmin({ setupStatus }: { setupStatus?: GitHubSetupStatus | null }) {
  const { settings, error: loadError, isLoading, mutate } = useGitHubSettings();
  if (isLoading) return <LoadingState />;
  if (loadError || !settings) {
    return <LoadError title="Could not load the GitHub settings" error={loadError instanceof Error ? loadError.message : null} />;
  }
  return <GitHubSettingsView settings={settings} setupStatus={setupStatus ?? null}
    onSaved={(s) => mutate(s, { revalidate: false })} reload={() => mutate()} />;
}

function GitHubSettingsView({ settings, setupStatus, onSaved, reload }: {
  settings: GitHubSettings;
  setupStatus: GitHubSetupStatus | null;
  onSaved: (s: GitHubSettings) => Promise<unknown>;
  reload: () => Promise<unknown>;
}) {
  const reloadPolicy = useReloadGitHubPolicy();
  const plainOf = useCallback((s: GitHubSettings) =>
    Object.fromEntries(PLAIN_FIELDS.map((f) => [f, s[f] || ""])) as Record<PlainField, string>, []);
  const secretsOf = useCallback((s: GitHubSettings) =>
    Object.fromEntries(SECRET_FIELDS.map((f) => [f, emptySecretDraft(s[f], s.kms_available)])) as Record<SecretField, SecretDraft>, []);
  const [plain, setPlain] = useState(() => plainOf(settings));
  const [secrets, setSecrets] = useState(() => secretsOf(settings));
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setPlain(plainOf(settings));
    setSecrets(secretsOf(settings));
  }, [settings, plainOf, secretsOf]);

  const hostChanged = settings.source === "ui" && hostOf(plain.api_url) !== hostOf(settings.api_url);
  const dirty = PLAIN_FIELDS.some((f) => plain[f] !== (settings[f] || "")) || SECRET_FIELDS.some((f) => secretDraftDirty(secrets[f]));
  const missing = (field: SecretField) => needsReentry(settings.source, settings[field], secrets[field]);
  const hasKey = plain.kms_key_version.trim() !== ""
    || (secrets.private_key.mode !== "clear" && (settings.private_key !== null || secretDraftDirty(secrets.private_key)));
  const canSave = plain.app_id.trim() !== "" && hasKey && !SECRET_FIELDS.some(missing);

  async function save() {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const update: GitHubSettingsUpdate = Object.fromEntries(PLAIN_FIELDS.map((f) => [f, plain[f].trim()]));
      for (const field of SECRET_FIELDS) {
        const input = secretInputOf(secrets[field]);
        if (input) update[field] = input;
      }
      await onSaved(await saveGitHubSettings(update));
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
      await deleteGitHubSettings();
      await reload();
      setNotice(settings.env_configured ? "Reverted to the deployment's configuration." : "GitHub integration removed.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Remove failed");
    } finally {
      setSaving(false);
    }
  }

  async function test() {
    setTesting(true);
    setError(null);
    try {
      const result = await testGitHubConnection();
      await onSaved({ ...settings, status: result.status, detail: result.detail });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Connection test failed");
    } finally {
      setTesting(false);
    }
  }

  const updated = formatWhen(settings.updated_at);
  const setup = setupStatus ? setupMessage(setupStatus) : null;

  return (
    <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4 max-w-2xl">
      <div className="flex items-center gap-2">
        <GithubIcon className="w-4 h-4 text-slate-200" />
        <span className="text-sm font-semibold text-white">GitHub</span>
        <StatusPill status={settings.status} detail={settings.detail} testId="github-status" />
        <span className="flex-1" />
        <button onClick={() => void test()} disabled={testing || !settings.configured}
          className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-300 text-xs disabled:opacity-40">
          {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PlugZap className="w-3.5 h-3.5" />}Test connection
        </button>
      </div>
      {settings.source === "ui" && (updated || settings.updated_by) && (
        <p className="text-[11px] text-slate-500">
          Last changed{updated ? ` ${updated}` : ""}{settings.updated_by ? ` by ${settings.updated_by}` : ""}
        </p>
      )}
      {setup && (
        <p role="status" data-testid="github-setup-result"
          className={setup.ok ? "text-[11px] text-emerald-300 bg-emerald-950/30 border border-emerald-900 rounded-sm px-2 py-1.5"
            : "text-[11px] text-red-300 bg-red-950/30 border border-red-900 rounded-sm px-2 py-1.5"}>
          {setup.text}
        </p>
      )}

      <p className="text-[11px] text-slate-400 leading-relaxed">
        Connects carrier to a <span className="text-slate-200">GitHub App</span>. Once it is installed, carrier receives
        signed GitHub events (checks, pull requests, pushes, Dependabot alerts) and acts on the repositories with
        short-lived installation tokens: the routing rules below start workflows or auto-merge pull requests.
        Permissions: contents and pull requests read &amp; write; checks, commit statuses, metadata and Dependabot
        alerts read. Every carrier has its own App: <span className="text-slate-200">Create GitHub App</span> makes
        it on GitHub in one click; an App created by hand is entered in the settings below.
      </p>

      <SourceNote name="GitHub" source={settings.source} envConfigured={settings.env_configured}
        envVars="Helm values / GITHUB_APP_*" testId="github-source" />

      {!settings.configured && settings.editable && settings.can_create_app !== undefined && (
        <>
          <GitHubCreateApp settings={settings} />
          <p className="text-[11px] text-slate-500">Or, with an App created by hand on GitHub:</p>
        </>
      )}

      <section className="space-y-3">
        {(["app_id", "app_slug", "kms_key_version"] as const).map((f) => (
          <Field key={f} label={PLAIN_META[f].label} hint={PLAIN_META[f].hint}>
            <input type="text" value={plain[f]} aria-label={PLAIN_META[f].label} placeholder={PLAIN_META[f].placeholder}
              onChange={(e) => setPlain((p) => ({ ...p, [f]: e.target.value }))} className={dsFieldMonoCls} />
          </Field>
        ))}
        {SECRET_FIELDS.map((field) => (
          <SecretFieldEditor
            key={field}
            label={SECRET_META[field].label}
            hint={SECRET_META[field].hint}
            kind={settings[field]}
            secretRef={settings[`${field}_ref`]}
            draft={secrets[field]}
            onChange={(d) => setSecrets((prev) => ({ ...prev, [field]: d }))}
            kmsAvailable={settings.kms_available}
            kmsHint="No key to encrypt secrets with on this backend (INTEGRATION_SECRET_LOCAL_KEY / GITHUB_SECRET_KMS_KEY / INTEGRATION_SECRET_KMS_KEY / DATASOURCE_SECRET_KMS_KEY): typed values cannot be stored. Use a Secret Manager reference bound to the GitHub API host in SECRET_HOST_BINDINGS, or the Helm values."
            refPlaceholder={SECRET_META[field].refPlaceholder}
            mustReenter={(hostChanged && settings[field] === "encrypted") || (dirty && missing(field))}
            reentryReason={hostChanged && settings[field] === "encrypted"
              ? "The GitHub API host changed: re-enter this secret (its ciphertext is bound to the old host)."
              : "Overriding the deployment's configuration: enter this secret too (deployment secrets are never copied)."}
            allowClear={SECRET_META[field].allowClear}
            multiline={field === "private_key"}
            testId={`github-${field}`}
          />
        ))}
        {(["client_id", "api_url", "web_url"] as const).map((f) => (
          <Field key={f} label={PLAIN_META[f].label} hint={PLAIN_META[f].hint}>
            <input type="text" value={plain[f]} aria-label={PLAIN_META[f].label} placeholder={PLAIN_META[f].placeholder}
              onChange={(e) => setPlain((p) => ({ ...p, [f]: e.target.value }))} className={dsFieldMonoCls} />
          </Field>
        ))}
        <CopyField label="Webhook URL" value={settings.webhook_url}
          hint="The App's Webhook URL. Subscribe to Check run, Check suite, Pull request, Push and Dependabot alert." />
        <CopyField label="Setup URL" value={settings.setup_url}
          hint={'The App\'s Setup URL; tick "Redirect on update".'} />
      </section>

      {settings.editable && (
        <OverrideActions
          name="GitHub"
          source={settings.source}
          envConfigured={settings.env_configured}
          saving={saving}
          dirty={dirty}
          canSave={canSave}
          notice={notice}
          onSave={() => void save()}
          onRevert={revert}
          integration="github"
          removeConsequence="GitHub events are refused and nothing is merged or started from GitHub."
        />
      )}
      <ErrorLine error={error} />

      {settings.configured && settings.editable && settings.can_create_app !== undefined && (
        <details className="text-xs text-slate-300">
          <summary className="cursor-pointer text-[11px] text-slate-400">Replace with a new GitHub App</summary>
          <div className="mt-2"><GitHubCreateApp settings={settings} replace /></div>
        </details>
      )}

      {settings.configured && <GitHubInstallations canInstall={settings.can_install} />}
      {settings.configured && <IntegrationSetups integration="github" onApplied={() => void reloadPolicy()} />}
      <GitHubApps settings={settings} />
      <GitHubRulesEditor />
    </div>
  );
}

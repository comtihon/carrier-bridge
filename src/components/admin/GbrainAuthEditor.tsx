"use client";

/**
 * How carrier authenticates to one gbrain brain — the static API key, or an
 * OAuth `client_credentials` client (carrier as gbrain's executor) — and the
 * shared secret of gbrain's signed wake push. Secrets are shown only as how
 * they are held (encrypted / Secret Manager ref / deployment), never their
 * values, and are never prefilled.
 */

import type { GbrainAuthMethod, GbrainAuthUpdate, GbrainSettings } from "@/lib/api";
import { dsFieldCls, dsFieldMonoCls } from "../fieldStyles";
import {
  emptySecretDraft, Field, hostOf, SecretFieldEditor, secretDraftDirty, secretInputOf, type SecretDraft,
} from "./IntegrationSettingsParts";

export interface GbrainAuthDraft {
  type: "api_key" | "client_credentials";
  tokenUrl: string;
  clientId: string;
  scope: string;
  authMethod: GbrainAuthMethod;
  clientSecret: SecretDraft;
}

export function authDraftOf(s: GbrainSettings): GbrainAuthDraft {
  const a = s.auth;
  if (a?.type === "client_credentials") {
    return {
      type: "client_credentials",
      tokenUrl: a.token_url ?? "",
      clientId: a.client_id ?? "",
      scope: a.scope ?? "",
      authMethod: a.auth_method ?? "client_secret_basic",
      clientSecret: emptySecretDraft(a.client_secret ?? null, s.kms_available),
    };
  }
  return {
    type: "api_key", tokenUrl: "", clientId: "", scope: "", authMethod: "client_secret_basic",
    clientSecret: emptySecretDraft(null, s.kms_available),
  };
}

export function authDraftDirty(s: GbrainSettings, d: GbrainAuthDraft): boolean {
  const base = authDraftOf(s);
  return d.type !== base.type || d.tokenUrl.trim() !== base.tokenUrl || d.clientId.trim() !== base.clientId
    || d.scope.trim() !== base.scope || d.authMethod !== base.authMethod || secretDraftDirty(d.clientSecret);
}

/** Why the auth block cannot be saved as it stands, or null. */
export function authProblem(s: GbrainSettings, d: GbrainAuthDraft): string | null {
  if (d.type !== "client_credentials") return null;
  if (!d.tokenUrl.trim()) return "Enter the token endpoint.";
  try {
    const u = new URL(d.tokenUrl.trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") return "The token endpoint must be an http(s) URL.";
  } catch {
    return "The token endpoint is not a valid URL.";
  }
  if (!d.clientId.trim()) return "Enter the client id.";
  const stored = s.auth?.type === "client_credentials" ? s.auth : null;
  const storedKind = stored?.client_secret ?? null;
  const hostChanged = !!stored && hostOf(stored.token_url) !== hostOf(d.tokenUrl.trim());
  // A new client, a host change (the ciphertext is bound to the host), or overriding the deployment's.
  const needSecret = !storedKind || (hostChanged && storedKind === "encrypted")
    || (s.source === "env" && storedKind === "deployment");
  if (needSecret && !secretInputOf(d.clientSecret)) return "Enter the client secret.";
  return null;
}

/** The `auth` block to send, or undefined to keep what is stored. */
export function authUpdateOf(s: GbrainSettings, d: GbrainAuthDraft): GbrainAuthUpdate | undefined {
  if (!authDraftDirty(s, d)) return undefined;
  if (d.type === "api_key") return { type: "api_key" };
  const update: GbrainAuthUpdate = {
    type: "client_credentials",
    token_url: d.tokenUrl.trim(),
    client_id: d.clientId.trim(),
    scope: d.scope.trim(),
    auth_method: d.authMethod,
  };
  const secret = secretInputOf(d.clientSecret);
  if (secret) update.client_secret = secret;
  return update;
}

export function GbrainAuthEditor({ settings, draft, onChange, wake, onWakeChange, testPrefix }: {
  settings: GbrainSettings;
  draft: GbrainAuthDraft;
  onChange: (d: GbrainAuthDraft) => void;
  wake: SecretDraft;
  onWakeChange: (d: SecretDraft) => void;
  testPrefix: string;
}) {
  const set = <K extends keyof GbrainAuthDraft>(k: K, v: GbrainAuthDraft[K]) => onChange({ ...draft, [k]: v });
  const stored = settings.auth?.type === "client_credentials" ? settings.auth : null;
  const problem = authProblem(settings, draft);
  const kmsHint = "No key to encrypt secrets with on this backend: typed values cannot be stored. Use a Secret Manager reference.";
  return (
    <section className="space-y-3" aria-label="Authentication" data-testid={`${testPrefix}-auth`}>
      <h3 className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Authentication</h3>
      <Field label="Method" hint="client_credentials: carrier runs gbrain's maintenance as its executor (an OAuth client with grant profile executor).">
        <select aria-label="Authentication method" value={draft.type} className={dsFieldCls}
          onChange={(e) => set("type", e.target.value as GbrainAuthDraft["type"])}>
          <option value="api_key">API key (static bearer)</option>
          <option value="client_credentials">OAuth client credentials</option>
        </select>
      </Field>
      {draft.type === "client_credentials" && (
        <>
          <Field label="Token endpoint" hint="gbrain's OAuth token URL; the same egress rules as the gbrain URL apply.">
            <input type="url" aria-label="Token endpoint" value={draft.tokenUrl} className={dsFieldMonoCls}
              onChange={(e) => set("tokenUrl", e.target.value)} placeholder="https://brain.example.com/oauth/token" />
          </Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Client id">
              <input type="text" aria-label="Client id" value={draft.clientId} className={dsFieldMonoCls}
                onChange={(e) => set("clientId", e.target.value)} />
            </Field>
            <Field label="Scope" hint="e.g. read executor">
              <input type="text" aria-label="Scope" value={draft.scope} className={dsFieldMonoCls}
                onChange={(e) => set("scope", e.target.value)} />
            </Field>
            <Field label="Client auth">
              <select aria-label="Client auth method" value={draft.authMethod} className={dsFieldCls}
                onChange={(e) => set("authMethod", e.target.value as GbrainAuthMethod)}>
                <option value="client_secret_basic">Basic header</option>
                <option value="client_secret_post">In the body</option>
              </select>
            </Field>
          </div>
          <SecretFieldEditor
            label="Client secret"
            kind={stored?.client_secret ?? null}
            secretRef={settings.client_secret_ref ?? null}
            draft={draft.clientSecret}
            onChange={(d) => set("clientSecret", d)}
            kmsAvailable={settings.kms_available}
            kmsHint={kmsHint}
            refPlaceholder="gbrain-client-secret[#prop][@version]"
            mustReenter={!!problem && problem.includes("client secret")}
            reentryReason="Enter the client secret: a new client, a changed token host, or an override of the deployment's needs it."
            allowClear={false}
            testId={`${testPrefix}-client_secret`}
          />
        </>
      )}
      {problem && <p role="alert" className="text-[10px] text-amber-400" data-testid={`${testPrefix}-auth-problem`}>{problem}</p>}
      <SecretFieldEditor
        label="Wake secret"
        hint="Shared secret of gbrain's signed wake push (POST /api/v1/integrations/gbrain/wake). Without one every push is refused and triggers just poll."
        kind={settings.wake_secret ?? null}
        secretRef={settings.wake_secret_ref ?? null}
        draft={wake}
        onChange={onWakeChange}
        kmsAvailable={settings.kms_available}
        kmsHint={kmsHint}
        refPlaceholder="gbrain-wake-secret[#prop][@version]"
        mustReenter={false}
        reentryReason=""
        allowClear
        testId={`${testPrefix}-wake_secret`}
      />
    </section>
  );
}

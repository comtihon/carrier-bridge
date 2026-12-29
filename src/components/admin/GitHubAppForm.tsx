"use client";

import { useState } from "react";
import { Loader2, Save } from "lucide-react";
import { saveGitHubApp } from "@/lib/api";
import { appNameProblem } from "@/lib/githubApps";
import type { GitHubApp } from "@/lib/types";
import { dsFieldMonoCls } from "../fieldStyles";
import {
  emptySecretDraft, ErrorLine, Field, needsReentry, SecretFieldEditor, secretDraftDirty, secretInputOf,
} from "./IntegrationSettingsParts";
import { useUnsavedFlag } from "../shell/unsavedChanges";

/** Enter an App that exists on GitHub, or edit `app`. Its key goes one way: it is never shown again. */
export function GitHubAppForm({ app, taken = [], kmsAvailable, onSaved, onCancel }: {
  app?: GitHubApp;
  /** Names a new App cannot have. */
  taken?: string[];
  kmsAvailable: boolean;
  onSaved: (app: GitHubApp) => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(app?.name ?? "");
  const [appId, setAppId] = useState(app?.app_id ?? "");
  const [kmsKey, setKmsKey] = useState(app?.kms_key_version ?? "");
  const [key, setKey] = useState(() => emptySecretDraft(app?.private_key ?? null, kmsAvailable));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nameProblem = app ? null : appNameProblem(name, taken);
  const idProblem = /^\d+$/.test(appId.trim()) ? null : "The App ID is a number.";
  // Without a key to encrypt it with, an override needs the deployment's key typed again.
  const missingKey = app !== undefined && kmsKey.trim() === "" && needsReentry(app.source, app.private_key, key);
  const typedKey = secretInputOf(key);
  const hasKey = kmsKey.trim() !== ""
    || (key.mode !== "clear" && (typedKey !== undefined || (app !== undefined && app.private_key !== null && !missingKey)));
  const dirty = appId.trim() !== (app?.app_id ?? "") || kmsKey.trim() !== (app?.kms_key_version ?? "") || secretDraftDirty(key);
  useUnsavedFlag(dirty);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await onSaved(await saveGitHubApp(name, {
        app_id: appId.trim(), kms_key_version: kmsKey.trim(), ...(typedKey ? { private_key: typedKey } : {}),
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
      setSaving(false);
    }
  }

  return (
    <div role="group" aria-label={app ? `Edit ${app.name}` : "Use an existing App"} className="space-y-3 rounded-lg border border-slate-800 p-3">
      {!app && (
        <Field label="Name" hint={(name && nameProblem) || "What steps call it in carrier, e.g. workflows."}>
          <input type="text" value={name} aria-label="Name" placeholder="workflows"
            onChange={(e) => setName(e.target.value)} className={dsFieldMonoCls} />
        </Field>
      )}
      <Field label="App ID" hint={(appId && idProblem) || "On the App's settings page on GitHub."}>
        <input type="text" inputMode="numeric" value={appId} aria-label={app ? `App ID of ${app.name}` : "App ID of the additional App"}
          placeholder="123456" onChange={(e) => setAppId(e.target.value)} className={dsFieldMonoCls} />
      </Field>
      <SecretFieldEditor
        label={app ? `Private key of ${app.name}` : "Private key of the additional App"}
        hint="Paste the whole .pem; it is stored encrypted and not shown again."
        kind={app?.private_key ?? null}
        secretRef={app?.private_key_ref ?? null}
        draft={key}
        onChange={setKey}
        kmsAvailable={kmsAvailable}
        kmsHint="No key to encrypt secrets with on this backend (INTEGRATION_SECRET_LOCAL_KEY or a KMS key): a typed key cannot be stored. Use a Secret Manager reference or a Cloud KMS key version."
        refPlaceholder="github-app-private-key[#prop][@version]"
        mustReenter={missingKey}
        reentryReason="Overriding the deployment's App: enter its key too (deployment secrets are never copied)."
        allowClear={app !== undefined}
        multiline
        testId={`github-app-key-${app?.name ?? "new"}`}
      />
      <Field label="Or KMS key version" hint="Cloud KMS key version that holds the App's private key: the key never reaches carrier.">
        <input type="text" value={kmsKey} aria-label={app ? `KMS key version of ${app.name}` : "KMS key version of the additional App"}
          placeholder="projects/<p>/locations/<l>/keyRings/<r>/cryptoKeys/<k>/cryptoKeyVersions/1"
          onChange={(e) => setKmsKey(e.target.value)} className={dsFieldMonoCls} />
      </Field>
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => void save()}
          disabled={saving || !dirty || !hasKey || nameProblem !== null || idProblem !== null}
          className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed">
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
          {app ? "Save App" : "Add App"}
        </button>
        <button type="button" onClick={onCancel} disabled={saving}
          className="px-3 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-300 text-xs disabled:opacity-40">Cancel</button>
      </div>
      <ErrorLine error={error} />
    </div>
  );
}

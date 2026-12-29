"use client";

import { useState } from "react";
import { useUnsavedFlag } from "../shell/unsavedChanges";
import { Loader2 } from "lucide-react";
import { GithubIcon } from "@/components/GithubIcon";
import { startGitHubManifest } from "@/lib/api";
import { defaultAppName } from "@/lib/githubIntegration";
import type { GitHubSettings } from "@/lib/types";
import { dsFieldMonoCls } from "../fieldStyles";
import { ErrorLine, Field } from "./IntegrationSettingsParts";

/**
 * How the browser hands the manifest to GitHub: a POSTed form (GitHub's
 * manifest flow takes no JSON API call). Replaceable in tests.
 */
export const manifestForm = {
  submit(postUrl: string, manifest: Record<string, unknown>) {
    const form = document.createElement("form");
    form.method = "post";
    form.action = postUrl;
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = "manifest";
    input.value = JSON.stringify(manifest);
    form.appendChild(input);
    document.body.appendChild(form);
    form.submit();
  },
};

/**
 * "Create GitHub App": GitHub's App manifest flow. carrier builds the manifest
 * from its BASE_URL (webhook, setup URL, permissions, events), the browser
 * POSTs it to GitHub's "New GitHub App" page, GitHub creates the App and sends
 * the browser back to carrier, which stores the App's ID, key and secrets.
 * With `replace`, it creates a new App in place of the configured one.
 */
export function GitHubCreateApp({ settings, replace = false }: { settings: GitHubSettings; replace?: boolean }) {
  const [org, setOrg] = useState("");
  const [name, setName] = useState("");
  const [isPublic, setIsPublic] = useState(false);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useUnsavedFlag(!!(org || name));
  const available = settings.can_create_app === true;
  const placeholder = defaultAppName(settings.webhook_url);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const started = await startGitHubManifest({
        org: org.trim() || undefined, name: name.trim() || undefined, public: isPublic, replace,
      });
      manifestForm.submit(started.post_url, started.manifest);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start Create GitHub App");
      setBusy(false);
    }
  }

  const prefix = replace ? "New App " : "";
  return (
    <section className="space-y-3 rounded-lg border border-slate-800 p-3" aria-label={replace ? "Replace the GitHub App" : "Create GitHub App"}>
      <p className="text-[11px] text-slate-400 leading-relaxed">
        {replace
          ? "Creates a new GitHub App and stores it in place of the configured one. Installations of the old App stay listed until you remove them; uninstall or delete the old App on GitHub."
          : "Recommended: carrier creates its own GitHub App on GitHub with one click, with the webhook, setup URL, permissions and events already filled in, and stores the App ID, private key and secrets itself. Or create the App by hand and fill in the settings below."}
      </p>
      <Field label={`${prefix}Organization (optional)`} hint="The GitHub organization to create the App in; you need to be an owner or App manager there. Blank: your personal account.">
        <input type="text" value={org} aria-label={`${prefix}Organization`} placeholder="acme"
          onChange={(e) => setOrg(e.target.value)} className={dsFieldMonoCls} />
      </Field>
      <Field label={`${prefix}App name (optional)`} hint="GitHub App names are unique across GitHub, at most 34 characters. You can still change it on GitHub before creating the App.">
        <input type="text" value={name} aria-label={`${prefix}App name`} placeholder={placeholder} maxLength={34}
          onChange={(e) => setName(e.target.value)} className={dsFieldMonoCls} />
      </Field>
      <label className="flex items-start gap-2 text-xs text-slate-300">
        <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} className="mt-0.5" />
        <span>
          Installable on any account
          <span className="block text-[11px] text-slate-500">Off: only the account that owns the App can install it.</span>
        </span>
      </label>
      {replace && (
        <label className="flex items-start gap-2 text-xs text-amber-300">
          <input type="checkbox" checked={confirmReplace} onChange={(e) => setConfirmReplace(e.target.checked)} className="mt-0.5" />
          <span>Replace the configured App</span>
        </label>
      )}
      {!available && (
        <p className="text-[11px] text-amber-300" data-testid="github-create-app-unavailable">
          Needs INTEGRATION_SECRET_LOCAL_KEY or a KMS key (GITHUB_SECRET_KMS_KEY / INTEGRATION_SECRET_KMS_KEY) on the backend to store the App&apos;s
          private key. Create the App by hand instead and fill in the settings below.
        </p>
      )}
      <button type="button" onClick={() => void create()} disabled={busy || !available || (replace && !confirmReplace)}
        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs disabled:opacity-40">
        {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <GithubIcon className="w-3.5 h-3.5" />}
        {replace ? "Create a new GitHub App" : "Create GitHub App"}
      </button>
      <ErrorLine error={error} />
    </section>
  );
}

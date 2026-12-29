"use client";

import { useState } from "react";
import { useUnsavedFlag } from "../shell/unsavedChanges";
import { Loader2 } from "lucide-react";
import { GithubIcon } from "@/components/GithubIcon";
import { startGitHubAppManifest } from "@/lib/api";
import {
  APP_NAME_MAX, APP_PERMISSIONS, appNameProblem, defaultGitHubAppName, WORKFLOW_FILES, type PermissionChoice,
} from "@/lib/githubApps";
import { dsFieldCls, dsFieldMonoCls } from "../fieldStyles";
import { ErrorLine, Field } from "./IntegrationSettingsParts";
import { manifestForm } from "./GitHubCreateApp";

/** Create an additional App with GitHub's manifest flow, as the main App is created. */
export function GitHubAppCreate({ available, mainSlug, taken, onCancel }: {
  available: boolean;
  mainSlug: string;
  taken: string[];
  onCancel: () => void;
}) {
  const [name, setName] = useState("");
  const [org, setOrg] = useState("");
  const [githubName, setGithubName] = useState("");
  const [custom, setCustom] = useState(false);
  const [chosen, setChosen] = useState<PermissionChoice>(WORKFLOW_FILES);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useUnsavedFlag(!!(name || org || githubName) || custom);

  const problem = appNameProblem(name, taken);
  const permissions = custom ? chosen : WORKFLOW_FILES;

  function choose(permission: string, level: string) {
    const next = { ...chosen };
    if (level === "read" || level === "write") next[permission] = level;
    else delete next[permission];
    setChosen(next);
  }

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const started = await startGitHubAppManifest(name, {
        app_name: githubName.trim() || defaultGitHubAppName(mainSlug, name),
        ...(org.trim() ? { organization: org.trim() } : {}),
        permissions,
      });
      manifestForm.submit(started.post_url, started.manifest);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start Create on GitHub");
      setBusy(false);
    }
  }

  return (
    <div role="group" aria-label="Create an additional App on GitHub" className="space-y-3 rounded-lg border border-slate-800 p-3">
      <Field label="Name" hint={(name && problem) || "What steps call it in carrier, e.g. workflows."}>
        <input type="text" value={name} aria-label="Name" placeholder="workflows"
          onChange={(e) => setName(e.target.value)} className={dsFieldMonoCls} />
      </Field>
      <Field label="Organization (optional)" hint="Where the App is created; you need to be an owner or App manager there. Blank: your personal account.">
        <input type="text" value={org} aria-label="Organization of the additional App" placeholder="acme"
          onChange={(e) => setOrg(e.target.value)} className={dsFieldMonoCls} />
      </Field>
      <Field label="Name on GitHub (optional)" hint={`Unique across GitHub, at most ${APP_NAME_MAX} characters.`}>
        <input type="text" value={githubName} aria-label="Name on GitHub" maxLength={APP_NAME_MAX}
          placeholder={defaultGitHubAppName(mainSlug, name || "workflows")}
          onChange={(e) => setGithubName(e.target.value)} className={dsFieldMonoCls} />
      </Field>
      <Field label="Permissions">
        <select aria-label="Permissions" value={custom ? "custom" : "workflow-files"} className={dsFieldCls}
          onChange={(e) => setCustom(e.target.value === "custom")}>
          <option value="workflow-files">Workflow files (contents and workflows: write)</option>
          <option value="custom">Custom</option>
        </select>
      </Field>
      {custom && (
        <div className="grid grid-cols-2 gap-2">
          {Object.entries(APP_PERMISSIONS).map(([permission, { label, levels }]) => (
            <Field key={permission} label={label}>
              <select aria-label={`${label} permission`} value={chosen[permission] ?? ""} className={dsFieldCls}
                onChange={(e) => choose(permission, e.target.value)}>
                <option value="">No access</option>
                {levels.map((level) => <option key={level} value={level}>{level}</option>)}
              </select>
            </Field>
          ))}
        </div>
      )}
      {!available && (
        <p className="text-[11px] text-amber-300">
          Needs INTEGRATION_SECRET_LOCAL_KEY or a KMS key on the backend to store the App&apos;s private key. Create the App by hand and use an existing App instead.
        </p>
      )}
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => void create()}
          disabled={busy || !available || problem !== null || Object.keys(permissions).length === 0}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs disabled:opacity-40">
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <GithubIcon className="w-3.5 h-3.5" />}Continue on GitHub
        </button>
        <button type="button" onClick={onCancel} disabled={busy}
          className="px-3 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-300 text-xs disabled:opacity-40">Cancel</button>
      </div>
      <ErrorLine error={error} />
    </div>
  );
}

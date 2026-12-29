"use client";

/**
 * Building blocks shared by the integration settings screens (Sentry, gbrain).
 *
 * The model, the same for every integration: the deployment (Helm / env) may
 * configure it, and the screen shows that configuration with its source —
 * secrets only as "set by the deployment", never their values. Saving here
 * stores an override that is used instead of the deployment's; reverting
 * deletes the override and the deployment's configuration applies again.
 * Deployment secrets are never copied, so a first override needs them entered
 * again.
 */

import React from "react";
import { CheckCircle2, Info, Loader2, RotateCcw, Save, Trash2, XCircle } from "lucide-react";
import { dsFieldCls, dsFieldMonoCls } from "../fieldStyles";
import { useUnsavedFlag } from "../shell/unsavedChanges";
import { IntegrationActionDialog } from "./IntegrationActionDialog";

/** How a secret is held. The value itself never leaves the backend. */
export type SecretKind = "deployment" | "encrypted" | "secret_ref" | null;
export type IntegrationSource = "env" | "ui" | null;
export type IntegrationStatus = "not_configured" | "unavailable" | "ok";

/** A secret change: a typed value (encrypted by the backend), a Secret Manager reference, or a clear. */
export type SecretInput = { value: string } | { secret_ref: string };

export type SecretMode = "value" | "secret_ref" | "clear";

export interface SecretDraft {
  mode: SecretMode;
  /** Typed value or Secret Manager reference; "" = keep what is stored. */
  text: string;
}

const KIND_LABEL: Record<Exclude<SecretKind, null>, string> = {
  deployment: "set by the deployment",
  encrypted: "stored encrypted",
  secret_ref: "Secret Manager reference",
};

export function formatWhen(iso: string | null): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? iso : new Date(t).toLocaleString();
}

export function hostOf(url: string): string {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return url;
  }
}

export function emptySecretDraft(kind: SecretKind, kmsAvailable: boolean): SecretDraft {
  if (kind === "secret_ref") return { mode: "secret_ref", text: "" };
  return { mode: kmsAvailable ? "value" : "secret_ref", text: "" };
}

/** What to send for one secret, or `undefined` to keep what is stored. */
export function secretInputOf(draft: SecretDraft): SecretInput | undefined {
  if (draft.mode === "clear") return { value: "" };
  const text = draft.text.trim();
  if (!text) return undefined;
  return draft.mode === "secret_ref" ? { secret_ref: text } : { value: text };
}

export function secretDraftDirty(draft: SecretDraft): boolean {
  return draft.mode === "clear" || draft.text.trim() !== "";
}

/**
 * A deployment secret the first override has to replace: the override is
 * stored whole and deployment secrets are never copied into it.
 */
export function needsReentry(source: IntegrationSource, kind: SecretKind, draft: SecretDraft): boolean {
  return source === "env" && kind === "deployment" && !secretDraftDirty(draft);
}

export function Field({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-[11px] font-semibold text-slate-300">{label}</span>
      {children}
      {hint && <span className="block text-[10px] text-slate-500">{hint}</span>}
    </label>
  );
}

export function StatusPill({ status, detail, testId }: { status: IntegrationStatus; detail: string | null; testId: string }) {
  if (status === "ok") {
    return (
      <span data-testid={testId} className="flex items-center gap-1 text-[11px] text-emerald-400" title={detail ?? undefined}>
        <CheckCircle2 className="w-3.5 h-3.5" />Connected{detail ? ` — ${detail}` : ""}
      </span>
    );
  }
  if (status === "unavailable") {
    return (
      <span data-testid={testId} className="flex items-center gap-1 text-[11px] text-red-400">
        <XCircle className="w-3.5 h-3.5" />Unavailable{detail ? ` — ${detail}` : ""}
      </span>
    );
  }
  return <span data-testid={testId} className="text-[11px] text-slate-500">Not configured</span>;
}

/** Where the configuration in effect comes from. */
export function SourceNote({ name, source, envConfigured, envVars, testId }: {
  name: string;
  source: IntegrationSource;
  envConfigured: boolean;
  envVars: string;
  testId: string;
}) {
  let text: React.ReactNode;
  if (source === "env") {
    text = (
      <>
        {name} is configured by the deployment ({envVars}). Its secrets are not shown. Saving here overrides that
        configuration — enter its secrets again, they are never copied.
      </>
    );
  } else if (source === "ui" && envConfigured) {
    text = (
      <>
        These settings override the deployment&apos;s configuration ({envVars}). Revert to use the deployment&apos;s again.
      </>
    );
  } else if (source === "ui") {
    text = <>Configured here. The deployment does not configure {name}.</>;
  } else {
    return null;
  }
  return (
    <p role="note" data-testid={testId}
      className="flex items-start gap-1.5 text-[11px] text-slate-300 bg-slate-800/60 border border-slate-700 rounded-sm px-2 py-1.5">
      <Info className="w-3.5 h-3.5 shrink-0 mt-px text-slate-400" />
      <span>{text}</span>
    </p>
  );
}

export function SecretFieldEditor({
  label, hint, kind, secretRef, draft, onChange, kmsAvailable, kmsHint, refPlaceholder,
  mustReenter, reentryReason, allowClear, testId, disabled, multiline = false,
}: {
  label: string;
  hint?: string;
  kind: SecretKind;
  secretRef: string | null;
  draft: SecretDraft;
  onChange: (d: SecretDraft) => void;
  kmsAvailable: boolean;
  kmsHint: string;
  refPlaceholder: string;
  /** Show a re-entry warning (host changed, or overriding the deployment). */
  mustReenter: boolean;
  reentryReason: string;
  allowClear: boolean;
  testId: string;
  disabled?: boolean;
  /** A value of several lines, such as a PEM key: a password input would drop its line breaks. */
  multiline?: boolean;
}) {
  const stored = kind ? `${KIND_LABEL[kind]}${kind === "secret_ref" && secretRef ? `: ${secretRef}` : ""}` : "not set";
  const valuePlaceholder = kind && kind !== "deployment" ? "Leave blank to keep the stored value" : "Paste the value";
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <span className="text-[11px] font-semibold text-slate-300">{label}</span>
        <span className="text-[10px] text-slate-500" data-testid={`${testId}-kind`}>({stored})</span>
      </div>
      <div className="flex items-center gap-1.5">
        <select aria-label={`${label} source`} value={draft.mode} disabled={disabled}
          onChange={(e) => onChange({ mode: e.target.value as SecretMode, text: "" })}
          className={`${dsFieldCls} w-44! shrink-0`}>
          <option value="value" disabled={!kmsAvailable}>Type value (encrypted)</option>
          <option value="secret_ref">Secret Manager ref</option>
          {allowClear && <option value="clear">None</option>}
        </select>
        {draft.mode === "value" && multiline ? (
          <textarea
            autoComplete="off"
            spellCheck={false}
            rows={3}
            aria-label={label}
            value={draft.text}
            disabled={disabled}
            onChange={(e) => onChange({ ...draft, text: e.target.value })}
            placeholder={valuePlaceholder}
            className={`${dsFieldMonoCls} [-webkit-text-security:disc]`}
          />
        ) : draft.mode !== "clear" && (
          <input
            type={draft.mode === "value" ? "password" : "text"}
            autoComplete="new-password"
            aria-label={label}
            value={draft.text}
            disabled={disabled}
            onChange={(e) => onChange({ ...draft, text: e.target.value })}
            placeholder={draft.mode === "secret_ref" ? refPlaceholder : valuePlaceholder}
            className={dsFieldMonoCls}
          />
        )}
      </div>
      {hint && <p className="text-[10px] text-slate-500">{hint}</p>}
      {!kmsAvailable && (
        <p className="text-[10px] text-amber-400/80">{kmsHint}</p>
      )}
      {mustReenter && (
        <p className="text-[10px] text-amber-400" data-testid={`${testId}-reenter`}>{reentryReason}</p>
      )}
    </div>
  );
}

/** Save, and Revert (to the deployment's configuration) / Remove with a confirmation. */
export function OverrideActions({
  name, source, envConfigured, saving, dirty, canSave, notice, onSave, onRevert, integration, removeConsequence,
}: {
  name: string;
  source: IntegrationSource;
  envConfigured: boolean;
  saving: boolean;
  dirty: boolean;
  canSave: boolean;
  notice: string | null;
  onSave: () => void;
  onRevert: () => void | Promise<void>;
  /** The integration this is all of: removing it asks for its name and lists what uses it. */
  integration?: string;
  /** What removing it without a deployment configuration breaks. */
  removeConsequence: string;
}) {
  const [confirm, setConfirm] = React.useState(false);
  useUnsavedFlag(dirty);
  const revertLabel = envConfigured ? "Revert to deployment config" : "Remove";
  return (
    <>
      <div className="flex items-center gap-2">
        <button onClick={onSave} disabled={saving || !dirty || !canSave}
          className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed">
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
          {source === "env" ? "Save override" : "Save"}
        </button>
        {source === "ui" && (
          <button onClick={() => setConfirm(true)} disabled={saving}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-300 text-xs font-semibold disabled:opacity-40">
            {envConfigured ? <RotateCcw className="w-3.5 h-3.5" /> : <Trash2 className="w-3.5 h-3.5" />}{revertLabel}
          </button>
        )}
        {dirty && <span className="text-[11px] text-amber-400">Unsaved changes</span>}
        {notice && !dirty && <span className="text-[11px] text-emerald-400">{notice}</span>}
      </div>
      {confirm && integration && !envConfigured ? (
        <IntegrationActionDialog integration={integration} label={name} action="delete" onClose={() => setConfirm(false)}
          onConfirm={async () => { await onRevert(); setConfirm(false); }} />
      ) : confirm && (
        <div className="text-[11px] text-slate-400 bg-red-950/20 border border-red-900/60 rounded-sm px-2 py-1.5 flex items-center gap-2">
          <p className="flex-1">
            {envConfigured
              ? `Revert ${name} to the deployment's configuration? The settings stored here, with their credentials, are deleted.`
              : `Remove the ${name} integration? Its stored credentials are deleted; ${removeConsequence}`}
          </p>
          <button onClick={() => setConfirm(false)} className="px-2 py-0.5 rounded-sm bg-slate-800 text-slate-300 hover:bg-slate-700">Cancel</button>
          <button onClick={() => { setConfirm(false); onRevert(); }}
            className="px-2 py-0.5 rounded-sm bg-red-700 text-white hover:bg-red-600">{envConfigured ? "Revert" : "Remove"}</button>
        </div>
      )}
    </>
  );
}

export function LoadingState() {
  return (
    <div className="flex-1 flex items-center justify-center gap-3 text-slate-500">
      <Loader2 className="w-5 h-5 animate-spin" /><span className="text-sm">Loading…</span>
    </div>
  );
}

export function LoadError({ title, error }: { title: string; error: string | null }) {
  return (
    <div className="flex-1 flex flex-col items-center justify-center gap-2 px-6 text-center">
      <p className="text-sm font-medium text-red-400">{title}</p>
      <p className="text-xs font-mono text-slate-500">{error}</p>
    </div>
  );
}

export function ErrorLine({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <p role="alert" className="text-[11px] text-red-400 bg-red-950/30 border border-red-800 rounded-sm px-2 py-1 whitespace-pre-wrap font-mono">{error}</p>
  );
}

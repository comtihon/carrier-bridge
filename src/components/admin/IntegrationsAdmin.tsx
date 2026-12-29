"use client";

import { useState } from "react";
import { ArrowLeft, Brain, Loader2, Pencil, Plus, Power, Trash2 } from "lucide-react";
import { clsx } from "clsx";
import { GithubIcon } from "@/components/GithubIcon";
import { deleteGbrainSettings, deleteGitHubSettings, deleteSentrySettings, setIntegrationEnabled } from "@/lib/api";
import type { GitHubSetupStatus } from "@/lib/githubIntegration";
import { useIntegration, type IntegrationId, type IntegrationState } from "@/hooks/useIntegrations";
import { refreshBrainHealth, useBrainsOverview } from "../BrainAccess";
import { ModalShell } from "../IntegrationWorkflows";
import { refreshSentryHealth, SentryIcon } from "../SentryIntegration";
import { GbrainAdmin } from "./GbrainAdmin";
import { GitHubAdmin } from "./GitHubAdmin";
import { SentryAdmin } from "./SentryAdmin";
import { IntegrationActionDialog } from "./IntegrationActionDialog";

interface IntegrationMeta {
  id: IntegrationId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  description: string;
  remove: () => Promise<void>;
  /** Tell the rail's status icons after a change. */
  refresh?: () => Promise<unknown>;
}

const INTEGRATIONS: IntegrationMeta[] = [
  {
    id: "github", label: "GitHub", icon: GithubIcon, remove: deleteGitHubSettings,
    description: "Start workflows from pull requests, checks and pushes, and act on repositories.",
  },
  {
    id: "sentry", label: "Sentry", icon: SentryIcon, remove: deleteSentrySettings, refresh: refreshSentryHealth,
    description: "Start workflows from Sentry issues, and read, comment on and resolve them.",
  },
  {
    id: "gbrain", label: "gbrain", icon: Brain, remove: deleteGbrainSettings, refresh: refreshBrainHealth,
    description: "Shared company memory that agents can read and write.",
  },
];

export function isIntegrationId(id: string): id is IntegrationId {
  return INTEGRATIONS.some((i) => i.id === id);
}

/**
 * Every integration in one tab: the active ones as cards, the others behind
 * "New integration". A card opens the integration's own page.
 */
export function IntegrationsAdmin({ selected, onSelect, githubSetup, onOpenWorkflow }: {
  /** The integration whose page is open; null = the list. */
  selected: IntegrationId | null;
  onSelect: (id: IntegrationId | null) => void;
  githubSetup?: GitHubSetupStatus | null;
  onOpenWorkflow?: (id: string) => void;
}) {
  if (!selected) return <IntegrationList onOpen={onSelect} />;
  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <button type="button" onClick={() => onSelect(null)}
        className="self-start flex items-center gap-1 mx-4 mt-3 text-[11px] text-slate-400 hover:text-slate-200">
        <ArrowLeft className="w-3 h-3" />All integrations
      </button>
      {selected === "github" ? <GitHubAdmin setupStatus={githubSetup} />
        : selected === "sentry" ? <SentryAdmin onOpenWorkflow={onOpenWorkflow} />
          : <GbrainAdmin onOpenWorkflow={onOpenWorkflow} />}
    </div>
  );
}

function IntegrationList({ onOpen }: { onOpen: (id: IntegrationId) => void }) {
  const github = useIntegration("github");
  const sentry = useIntegration("sentry");
  const gbrain = useIntegration("gbrain");
  const brains = useBrainsOverview();
  const [picking, setPicking] = useState(false);
  const all = { github, sentry, gbrain };
  const rows = INTEGRATIONS.map((meta) => ({ meta, ...all[meta.id] }));
  const isActive = (id: IntegrationId, state: IntegrationState | null) =>
    !!state?.settings?.configured || !!state?.dependents?.configured
    // Teams can have a brain of their own without a default one.
    || (id === "gbrain" && !!brains && brains.brains.length > 0);
  const shown = rows.filter((r) => r.error || isActive(r.meta.id, r.state));
  const offered = rows.filter((r) => r.state?.settings && !isActive(r.meta.id, r.state));
  const loading = rows.some((r) => !r.state && !r.error);

  return (
    <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
      <div className="flex justify-end">
        <button type="button" onClick={() => setPicking(true)} disabled={loading}
          className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold disabled:opacity-40">
          <Plus className="w-3 h-3" />New integration
        </button>
      </div>
      {shown.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map(({ meta, state, error, reload }) => (
            <IntegrationCard key={meta.id} meta={meta} state={state} error={error} onOpen={() => onOpen(meta.id)}
              onChanged={async () => { await Promise.all([reload(), meta.refresh?.()]); }} />
          ))}
        </ul>
      )}
      {loading ? <Loader2 className="w-4 h-4 mx-auto animate-spin text-slate-500" aria-label="Loading" />
        : shown.length === 0 && <p className="text-xs text-slate-500 text-center py-6">No integrations yet.</p>}
      {picking && (
        <ModalShell title="New integration" onClose={() => setPicking(false)}>
          {offered.length === 0
            ? <p className="text-xs text-slate-400">Every integration that this backend offers is already set up.</p>
            : (
              <ul className="space-y-2">
                {offered.map(({ meta: { id, label, icon: Icon, description } }) => (
                  <li key={id}>
                    <button type="button" onClick={() => { setPicking(false); onOpen(id); }}
                      className="w-full flex items-start gap-3 rounded-lg border border-slate-700 px-3 py-2 text-left hover:bg-slate-800">
                      <Icon className="w-5 h-5 shrink-0 mt-0.5 text-slate-200" />
                      <span>
                        <span className="block text-xs font-semibold text-slate-100">{label}</span>
                        <span className="block text-[11px] text-slate-400">{description}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
        </ModalShell>
      )}
    </div>
  );
}

function statusOf(id: IntegrationId, state: IntegrationState | null, error: Error | undefined): { text: string; cls: string; title?: string } {
  if (error) return { text: "Could not load", cls: "text-red-400", title: error.message };
  if (state?.dependents?.enabled === false) return { text: "Turned off", cls: "text-slate-400" };
  const { status, detail } = state?.settings ?? {};
  if (status === "ok") return { text: "Connected", cls: "text-emerald-400", title: detail ?? undefined };
  if (status === "unavailable") return { text: "Unavailable", cls: "text-red-400", title: detail ?? undefined };
  return { text: id === "gbrain" ? "Team brains only" : "Not configured", cls: "text-slate-400" };
}

const iconBtn = "relative z-10 p-1 rounded-sm hover:bg-slate-700 text-slate-500 hover:text-slate-200 disabled:opacity-40";

function IntegrationCard({ meta, state, error, onOpen, onChanged }: {
  meta: IntegrationMeta;
  state: IntegrationState | null;
  error: Error | undefined;
  onOpen: () => void;
  onChanged: () => Promise<void>;
}) {
  const { id, label, icon: Icon, description } = meta;
  const [asking, setAsking] = useState<"delete" | "off" | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const settings = state?.settings;
  const dependents = state?.dependents;
  const status = statusOf(id, state, error);
  const byDeployment = !!settings?.env_configured;
  // With a deployment configuration behind it, deleting would only bring that one back: its page has "Revert".
  const deletable = !!settings?.editable && settings.source === "ui" && !byDeployment && dependents?.deletable !== false;
  const switchable = !!settings?.editable && !!dependents?.configured;
  const off = dependents?.enabled === false;

  async function turnOn() {
    setBusy(true);
    setFailure(null);
    try {
      await setIntegrationEnabled(id, true);
      await onChanged();
    } catch (err) {
      setFailure(err instanceof Error ? err.message : "Request failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <li data-testid={`integration-${id}`}
      className="relative rounded-xl border border-slate-800 bg-slate-900/40 p-3 space-y-2 hover:border-slate-600 transition-colors">
      <div className="flex items-start gap-3">
        <Icon className={clsx("w-7 h-7 shrink-0", off ? "text-slate-600" : "text-slate-200")} />
        <div className="flex-1 min-w-0">
          {/* The button covers the card; the actions lie above it. */}
          <button type="button" onClick={onOpen} aria-label={`Open ${label}`}
            className="text-sm font-semibold text-white after:absolute after:inset-0 after:rounded-xl focus-visible:outline-hidden focus-visible:after:ring-1 focus-visible:after:ring-emerald-500">
            {label}
          </button>
          <p className={clsx("text-[11px]", status.cls)} title={status.title}>{status.text}</p>
        </div>
        <button type="button" onClick={onOpen} title="Edit" aria-label={`Edit ${label}`} className={iconBtn}>
          <Pencil className="w-3.5 h-3.5" />
        </button>
        {switchable && (
          <button type="button" disabled={busy} onClick={() => (off ? void turnOn() : setAsking("off"))}
            title={off ? "Turn on" : "Turn off"} aria-label={`Turn ${off ? "on" : "off"} ${label}`} className={iconBtn}>
            <Power className="w-3.5 h-3.5" />
          </button>
        )}
        {deletable && (
          <button type="button" onClick={() => setAsking("delete")} title="Delete" aria-label={`Delete ${label}`}
            className={clsx(iconBtn, "hover:text-red-400")}>
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      <p className="text-[11px] text-slate-400">{description}</p>
      {byDeployment && (
        <p className="text-[10px] text-slate-500">
          {settings?.source === "ui" ? "Overrides the settings of the deployment" : "Managed by the deployment"}
        </p>
      )}
      {failure && <p role="alert" className="text-[11px] text-red-400">{failure}</p>}
      {asking && (
        <IntegrationActionDialog integration={id} label={label} action={asking} onClose={() => setAsking(null)}
          onConfirm={async () => {
            if (asking === "delete") await meta.remove();
            else await setIntegrationEnabled(id, false);
            await onChanged();
            setAsking(null);
          }} />
      )}
    </li>
  );
}

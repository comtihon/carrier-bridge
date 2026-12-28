"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, Copy, Loader2, Plug, X } from "lucide-react";
import {
  approveAppConnection, createAppKey, denyAppConnection, listAgents, lookupAppConnection,
  type AgentDefinition, type AppConnection, type ConnectedApp, type CreatedAppKey,
} from "@/lib/api";
import { agentsForApps, parseConnectAppHash, type ConnectAppLink } from "@/lib/connectedApps";
import { formatClock } from "@/lib/runners";

/**
 * Connecting an app (Immich) to carrier.
 *
 * The app asks carrier for a connection and sends its admin here with
 * `#connect-app=<id>.<code>`. The admin compares the number with the one the
 * app shows, chooses the agents it may use, and approves. The credential goes
 * to the app over its own poll channel and never passes through this page.
 */

/** Calls `onOpen` when the page is (or becomes) a connect link, and drops the hash. */
export function useConnectAppDeepLink(onOpen: (link: ConnectAppLink) => void) {
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;
  useEffect(() => {
    const check = () => {
      const link = parseConnectAppHash(window.location.hash);
      if (!link) return;
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      onOpenRef.current(link);
    };
    check();
    window.addEventListener("hashchange", check);
    return () => window.removeEventListener("hashchange", check);
  }, []);
}

const primaryBtn =
  "flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-teal-700 text-white hover:bg-teal-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed";
const secondaryBtn =
  "px-3 py-1.5 text-xs rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700 transition-colors disabled:opacity-50";

function DialogShell({ title, onClose, children }: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title}
        className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-xl shadow-2xl overflow-y-auto max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-5 pt-4 pb-3 border-b border-slate-800">
          <Plug className="w-4 h-4 text-teal-400" />
          <p className="flex-1 text-sm font-semibold text-slate-100">{title}</p>
          <button onClick={onClose} title="Close"
            className="p-1 rounded hover:bg-slate-800 text-slate-500 hover:text-slate-200 transition-colors">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="p-5 space-y-4">{children}</div>
      </div>
    </div>
  );
}

function ErrorText({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="text-xs text-red-400 bg-red-950/30 border border-red-800 rounded-lg px-3 py-2">{children}</p>
  );
}

const messageOf = (err: unknown) => (err instanceof Error ? err.message : "Request failed");

/** The agents an app can use, and which of them are ticked (all at first). */
function useAppAgents() {
  const [agents, setAgents] = useState<AgentDefinition[] | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    listAgents().then(
      (all) => {
        if (!current) return;
        const usable = agentsForApps(all);
        setAgents(usable);
        setChosen(new Set(usable.map((agent) => agent.id)));
      },
      (err) => { if (current) setError(messageOf(err)); },
    );
    return () => { current = false; };
  }, []);
  return { agents, chosen, setChosen, error };
}

function AgentChoice({ agents, chosen, onChange }: {
  agents: AgentDefinition[] | null;
  chosen: Set<string>;
  onChange: (chosen: Set<string>) => void;
}) {
  if (!agents) return <p className="text-xs text-slate-500">Loading agents…</p>;
  if (agents.length === 0) {
    return (
      <p className="text-xs text-amber-300/90">
        There is no agent that can work for an app. Connect a machine with Claude Code or Codex in the Runners panel first.
      </p>
    );
  }
  return (
    <fieldset className="space-y-1">
      <legend className="text-xs font-medium text-slate-400 mb-1">Agents it may use</legend>
      {agents.map((agent) => (
        <label key={agent.id} className="flex items-center gap-2 text-xs text-slate-300">
          <input type="checkbox" checked={chosen.has(agent.id)}
            onChange={(e) => {
              const next = new Set(chosen);
              if (e.target.checked) next.add(agent.id); else next.delete(agent.id);
              onChange(next);
            }} />
          {agent.name || agent.id}
          <span className="font-mono text-[10px] text-slate-500">{agent.id}</span>
        </label>
      ))}
      <p className="text-[10px] text-slate-500 pt-1">
        Carrier makes copies of them for the app, without any tools. They run on your machines and subscriptions.
      </p>
    </fieldset>
  );
}

// ─── Approve an app ───────────────────────────────────────────────────────────

type Step =
  | { at: "loading" }
  | { at: "gone"; error: string }
  | { at: "confirm"; connection: AppConnection }
  | { at: "approved"; app: ConnectedApp }
  | { at: "denied" };

export function ApproveAppDialog({ link, onClose, onApproved }: {
  link: ConnectAppLink;
  onClose: () => void;
  onApproved?: () => void;
}) {
  const [step, setStep] = useState<Step>({ at: "loading" });
  const { id, code } = link;

  useEffect(() => {
    let current = true;
    lookupAppConnection(id, code).then(
      (connection) => { if (current) setStep({ at: "confirm", connection }); },
      (err) => { if (current) setStep({ at: "gone", error: messageOf(err) }); },
    );
    return () => { current = false; };
  }, [id, code]);

  return (
    <DialogShell title="Connect an app" onClose={onClose}>
      {step.at === "loading" && (
        <p className="flex items-center gap-2 text-xs text-slate-400">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />Loading…
        </p>
      )}
      {step.at === "gone" && (
        <>
          <ErrorText>{step.error}</ErrorText>
          <p className="text-xs text-slate-400">The link may have expired. Start the connection again in the app.</p>
        </>
      )}
      {step.at === "confirm" && (
        <ConfirmApp connection={step.connection} code={code}
          onApproved={(app) => { setStep({ at: "approved", app }); onApproved?.(); }}
          onDenied={() => setStep({ at: "denied" })} />
      )}
      {step.at === "approved" && (
        <>
          <p className="flex items-center gap-2 text-sm text-emerald-300">
            <Check className="w-4 h-4" />Connected <span className="font-semibold">{step.app.name}</span>
          </p>
          <p className="text-xs text-slate-400">
            The app picks this up within a few seconds. You can close this page and go back to it.
          </p>
        </>
      )}
      {step.at === "denied" && <p className="text-sm text-slate-300">Denied. The app will not be connected.</p>}
      {step.at !== "confirm" && (
        <div className="flex justify-end">
          <button onClick={onClose} className={secondaryBtn}>Close</button>
        </div>
      )}
    </DialogShell>
  );
}

function ConfirmApp({ connection, code, onApproved, onDenied }: {
  connection: AppConnection;
  code: string;
  onApproved: (app: ConnectedApp) => void;
  onDenied: () => void;
}) {
  const { agents, chosen, setChosen, error: agentsError } = useAppAgents();
  const [busy, setBusy] = useState<"approve" | "deny" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function act(kind: "approve" | "deny") {
    setBusy(kind);
    setError(null);
    try {
      if (kind === "deny") {
        await denyAppConnection(connection.id, code);
        onDenied();
      } else {
        onApproved(await approveAppConnection(connection.id, { code, agents: [...chosen] }));
      }
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(null);
    }
  }

  const rows: Array<[string, React.ReactNode]> = [
    ["App", <span key="n" className="font-semibold text-slate-100">{connection.name}</span>],
    ["Address", connection.url || "not given"],
    ["Version", connection.version || "—"],
    ["Request from", <span key="ip" className="font-mono">{connection.request_ip || "—"}</span>],
    ["Requested", connection.created_at ? formatClock(connection.created_at, Date.now()) : "—"],
  ];

  return (
    <>
      <div className="text-center space-y-1">
        <p className="text-xs text-slate-400">The app shows the same number:</p>
        <p data-testid="connect-code" className="font-mono text-2xl tracking-[0.3em] text-slate-100">{code}</p>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs" data-testid="connection-details">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-slate-500">{label}</dt>
            <dd className="text-slate-300 min-w-0 break-words">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="flex items-start gap-2 text-[11px] text-amber-300/90 bg-amber-950/30 border border-amber-800/60 rounded-lg px-3 py-2">
        <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
        Only approve if you started this in the app just now and the number is the same. Never approve a link that someone sent you.
      </p>
      <AgentChoice agents={agents} chosen={chosen} onChange={setChosen} />
      {(error ?? agentsError) && <ErrorText>{error ?? agentsError}</ErrorText>}
      <div className="flex gap-2 justify-end">
        <button onClick={() => act("deny")} disabled={!!busy}
          className="px-3 py-1.5 text-xs rounded-lg bg-red-900/60 text-red-200 hover:bg-red-800 transition-colors disabled:opacity-50">
          {busy === "deny" ? "Denying…" : "Deny"}
        </button>
        <button onClick={() => act("approve")} disabled={!!busy || chosen.size === 0} className={primaryBtn}>
          {busy === "approve" && <Loader2 className="w-3 h-3 animate-spin" />}Approve
        </button>
      </div>
    </>
  );
}

// ─── Connection key ───────────────────────────────────────────────────────────

/** For an app that cannot send its admin here: a key to paste into it, shown once. */
export function CreateAppKeyDialog({ onClose, onCreated }: { onClose: () => void; onCreated?: () => void }) {
  const { agents, chosen, setChosen, error: agentsError } = useAppAgents();
  const [created, setCreated] = useState<CreatedAppKey | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      setCreated(await createAppKey({ kind: "immich", agents: [...chosen] }));
      onCreated?.();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.key);
      setCopied(true);
    } catch {
      // Clipboard access can be denied; the key is on screen either way.
    }
  }

  return (
    <DialogShell title="Connection key for Immich" onClose={onClose}>
      {created ? (
        <>
          <p className="text-xs text-slate-400">
            Paste this key in Immich under Administration → Carrier. It works once, within an hour, and is not shown again.
          </p>
          <div className="relative">
            <pre data-testid="app-key"
              className="text-[11px] text-slate-200 font-mono whitespace-pre-wrap break-all bg-slate-950 border border-slate-800 rounded-lg px-3 py-2.5 pr-9">
              {created.key}
            </pre>
            <button onClick={copy} title={copied ? "Copied" : "Copy"}
              className="absolute top-1.5 right-1.5 p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200">
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          </div>
          <div className="flex justify-end">
            <button onClick={onClose} className={primaryBtn}>Done</button>
          </div>
        </>
      ) : (
        <>
          <AgentChoice agents={agents} chosen={chosen} onChange={setChosen} />
          {(error ?? agentsError) && <ErrorText>{error ?? agentsError}</ErrorText>}
          <div className="flex gap-2 justify-end">
            <button onClick={onClose} className={secondaryBtn}>Cancel</button>
            <button onClick={create} disabled={busy || chosen.size === 0} className={primaryBtn}>
              {busy && <Loader2 className="w-3 h-3 animate-spin" />}Create key
            </button>
          </div>
        </>
      )}
    </DialogShell>
  );
}

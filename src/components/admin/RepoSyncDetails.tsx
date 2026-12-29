"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { confirmRepoDeletions, getRepoConflict, resolveRepoConflict, type DefinitionRepo } from "@/lib/api";
import type { DefinitionRepoStatus, RepoConflictView, RepoItemProblem } from "@/lib/types";
import { ModalShell } from "../IntegrationWorkflows";

const messageOf = (err: unknown) => (err instanceof Error ? err.message : "Request failed");
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const btn = "px-2 py-0.5 rounded-sm border border-slate-700 hover:bg-slate-800 text-slate-300 disabled:opacity-40";
const danger = "px-2.5 py-1 rounded-sm bg-red-700 text-xs text-white hover:bg-red-600 disabled:opacity-40";

function heldOf(status: DefinitionRepoStatus) {
  const inGit = status.held_deletions?.in_git ?? [];
  const inCarrier = status.held_deletions?.in_carrier ?? [];
  return { inGit, inCarrier, count: inGit.length + inCarrier.length };
}

/** What waits or needs a decision between carrier and git, in the repository's row. */
export function RepoSyncBadges({ status, onOpen }: { status: DefinitionRepoStatus; onOpen: () => void }) {
  const held = heldOf(status).count;
  const decisions = [
    status.conflicts?.length ? plural(status.conflicts.length, "conflict") : null,
    held ? `${plural(held, "deletion")} to confirm` : null,
    status.blocked?.length ? `${status.blocked.length} not saved to git` : null,
    status.warnings?.length ? plural(status.warnings.length, "warning") : null,
  ].filter(Boolean);
  return (
    <>
      {!!status.pending && <div className="text-[10px] text-sky-300">{plural(status.pending, "change")} waiting to be saved to git</div>}
      {decisions.length > 0 && (
        <button type="button" onClick={onOpen} className="block text-left text-[10px] text-amber-300 hover:underline">
          {decisions.join(" · ")}
        </button>
      )}
    </>
  );
}

/** Conflicts, held deletions, blocked items and warnings of a repository, with their decisions. */
export function RepoSyncDetails({ repo, onChanged }: { repo: DefinitionRepo; onChanged: () => void }) {
  const [conflict, setConflict] = useState<RepoItemProblem | null>(null);
  const [confirming, setConfirming] = useState(false);
  const status = repo.status;
  if (!status) return null;
  const { conflicts, blocked, warnings } = status;
  const held = heldOf(status);
  return (
    <>
      {!!conflicts?.length && (
        <Section title="Changed in carrier and in git">
          {conflicts.map((c) => (
            <li key={`${c.kind}:${c.id}`} className="flex items-center gap-2">
              <Problem path={c.path} text={c.reason} />
              <button type="button" onClick={() => setConflict(c)} aria-label={`Resolve ${c.path}`} className={btn}>Resolve</button>
            </li>
          ))}
        </Section>
      )}
      {held.count > 0 && (
        <div>
          <p className="font-semibold text-slate-300">Many deletions at once</p>
          <p className="text-slate-400">
            {plural(held.count, "item")} would be deleted in one sync. Nothing is deleted until you confirm it.{" "}
            <button type="button" onClick={() => setConfirming(true)} className={btn}>Review</button>
          </p>
        </div>
      )}
      {!!blocked?.length && (
        <Section title="Not saved to git">
          {blocked.map((b) => <li key={`${b.kind}:${b.id}`}><Problem path={b.path} text={b.reason} /></li>)}
        </Section>
      )}
      {!!warnings?.length && (
        <Section title="Warnings">
          {warnings.map((w, i) => <li key={`${w.path}-${i}`}><Problem path={w.path} text={w.error} /></li>)}
        </Section>
      )}
      {conflict && (
        <ConflictDialog repo={repo} item={conflict} onClose={() => setConflict(null)}
          onResolved={() => { setConflict(null); onChanged(); }} />
      )}
      {confirming && (
        <HeldDeletionsDialog repo={repo} inGit={held.inGit} inCarrier={held.inCarrier} onClose={() => setConfirming(false)}
          onConfirmed={() => { setConfirming(false); onChanged(); }} />
      )}
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="font-semibold text-slate-300">{title}</p>
      <ul className="mt-1 space-y-0.5">{children}</ul>
    </div>
  );
}

function Problem({ path, text }: { path: string; text: string }) {
  return (
    <span className="font-mono text-[10px]"><span className="text-amber-300">{path}</span>: <span className="text-slate-400">{text}</span></span>
  );
}

function ConflictDialog({ repo, item, onClose, onResolved }: {
  repo: DefinitionRepo;
  item: RepoItemProblem;
  onClose: () => void;
  onResolved: () => void;
}) {
  const [view, setView] = useState<RepoConflictView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { kind, id } = item;
  useEffect(() => {
    let live = true;
    getRepoConflict(repo.id, kind, id).then(
      (v) => { if (live) setView(v); },
      (err) => { if (live) setError(messageOf(err)); },
    );
    return () => { live = false; };
  }, [repo.id, kind, id]);

  async function keep(side: "carrier" | "git") {
    setBusy(true);
    setError(null);
    try {
      await resolveRepoConflict(repo.id, kind, id, side);
      onResolved();
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <ModalShell title={`Conflict in ${item.path}`} onClose={onClose}>
      <p className="text-xs text-slate-400">It changed in carrier and in git. The version you keep replaces the other one.</p>
      {!view && !error && <Loader2 className="w-4 h-4 animate-spin text-slate-500" aria-label="Loading" />}
      {view && (["carrier", "git"] as const).map((side) => (
        <div key={side} className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-300">
            <span className="flex-1 font-semibold">{side === "carrier" ? "In carrier" : "In git"}</span>
            <button type="button" disabled={busy} onClick={() => void keep(side)} className={danger}>
              {view[side] === null ? "Delete it everywhere" : `Keep ${side === "carrier" ? "carrier's" : "git's"} version`}
            </button>
          </div>
          {view[side] === null
            ? <p className="text-xs text-slate-500">Deleted</p>
            : <pre className="max-h-44 overflow-auto rounded-sm border border-slate-800 bg-slate-950 p-2 text-[10px] text-slate-300">{view[side]}</pre>}
        </div>
      ))}
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
    </ModalShell>
  );
}

function HeldDeletionsDialog({ repo, inGit, inCarrier, onClose, onConfirmed }: {
  repo: DefinitionRepo;
  inGit: string[];
  inCarrier: string[];
  onClose: () => void;
  onConfirmed: () => void;
}) {
  // What is confirmed is what was on screen, whatever a sync finds meanwhile.
  const [shown] = useState({ inGit, inCarrier });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      await confirmRepoDeletions(repo.id, [...shown.inGit, ...shown.inCarrier]);
      onConfirmed();
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <ModalShell title={`Confirm deletions of ${repo.name}`} onClose={onClose}>
      {([["To be deleted from git", shown.inGit], ["To be deleted from carrier", shown.inCarrier]] as const).map(([title, items]) => items.length > 0 && (
        <div key={title} className="text-xs text-slate-300">
          <p className="font-semibold">{title}</p>
          <ul className="max-h-40 overflow-y-auto font-mono text-[11px] text-slate-400">
            {items.map((i) => <li key={i}>{i.replace(":", " ")}</li>)}
          </ul>
        </div>
      ))}
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className={btn}>Cancel</button>
        <button type="button" disabled={busy} onClick={() => void confirm()} className={danger}>
          Delete {plural(shown.inGit.length + shown.inCarrier.length, "item")}
        </button>
      </div>
    </ModalShell>
  );
}

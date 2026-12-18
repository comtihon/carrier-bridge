"use client";

/**
 * Shared company memory (gbrain): the status icon beside the backend status,
 * and the access picker used by the agent and workflow editors.
 *
 * Access is set twice — on the agent and on the workflow — and an agent step
 * gets the lower of the two, so the hints say which side caps which.
 */

import React, { useEffect, useState } from "react";
import { Brain } from "lucide-react";
import { clsx } from "clsx";
import {
  aggregateBrains, checkBrainHealth, listBrains,
  type BrainAccess, type BrainEntry, type BrainHealth, type BrainsAggregate, type BrainsOverview,
} from "@/lib/api";

export const BRAIN_ACCESS_OPTIONS: Array<{ value: BrainAccess; label: string }> = [
  { value: "none",  label: "None" },
  { value: "read",  label: "Read only" },
  { value: "write", label: "Read & write" },
];

/** Normalise whatever the backend stored (or left out) to a valid level. */
export function brainAccessOf(v: unknown): BrainAccess {
  return v === "read" || v === "write" ? v : "none";
}

export const BRAIN_REFRESH_MS = 60_000;

/** Every mounted `useBrainHealth`'s re-check, for `refreshBrainHealth`. */
const brainCheckers = new Set<() => Promise<void>>();

/**
 * Re-check the brain status everywhere it is shown now, e.g. right after the
 * gbrain settings changed, instead of waiting for the next interval.
 */
export async function refreshBrainHealth(): Promise<void> {
  await Promise.all(Array.from(brainCheckers, (check) => check()));
}

/**
 * The brain status, fetched on mount and — with `refreshMs` — re-checked on an
 * interval (and on `refreshBrainHealth`). `null` until the first answer arrives.
 */
export function useBrainHealth(refreshMs?: number): BrainHealth | null {
  const [health, setHealth] = useState<BrainHealth | null>(null);
  useEffect(() => {
    let live = true;
    const check = () => checkBrainHealth().then((h) => { if (live) setHealth(h); });
    brainCheckers.add(check);
    void check();
    const timer = refreshMs ? setInterval(() => void check(), refreshMs) : undefined;
    return () => {
      live = false;
      brainCheckers.delete(check);
      if (timer) clearInterval(timer);
    };
  }, [refreshMs]);
  return health;
}

/**
 * Every brain the caller can reach (the default one and teams' own), fetched
 * like `useBrainHealth`: on mount, on the interval and on `refreshBrainHealth`.
 */
export function useBrainsOverview(refreshMs?: number): BrainsOverview | null {
  const [overview, setOverview] = useState<BrainsOverview | null>(null);
  useEffect(() => {
    let live = true;
    const check = () => listBrains().then((o) => { if (live) setOverview(o); });
    brainCheckers.add(check);
    void check();
    const timer = refreshMs ? setInterval(() => void check(), refreshMs) : undefined;
    return () => {
      live = false;
      brainCheckers.delete(check);
      if (timer) clearInterval(timer);
    };
  }, [refreshMs]);
  return overview;
}

/** One line per brain, e.g. "SupplyCommander: unavailable — timeout". */
export function brainLine(b: BrainEntry): string {
  const state = b.status === "ok" ? "connected" : `unavailable${b.detail ? ` — ${b.detail}` : ""}`;
  return `${b.name}: ${state}`;
}

const AGGREGATE: Record<BrainsAggregate, { label: string; summary: string; color: string }> = {
  ok:      { label: "Brain connected",           summary: "connected",               color: "text-emerald-400" },
  mixed:   { label: "Some brains unavailable",   summary: "some brains unavailable", color: "text-amber-400" },
  down:    { label: "Brain unavailable",         summary: "unavailable",             color: "text-red-400" },
  none:    { label: "Brain not configured",      summary: "not configured",          color: "text-slate-500" },
  unknown: { label: "Brain unknown",             summary: "status unknown",          color: "text-slate-500" },
};

/** The icon's title: the summary, then each brain on its own line (several brains only). */
export function brainsTitle(overview: BrainsOverview): string {
  const agg = aggregateBrains(overview);
  const { brains } = overview;
  if (brains.length === 1) {
    const b = brains[0];
    return b.scope === "global" ? `Brain: ${b.status === "ok" ? "connected" : `unavailable${b.detail ? ` — ${b.detail}` : ""}`}` : `Brain ${brainLine(b)}`;
  }
  const head = `Brains: ${AGGREGATE[agg].summary}`;
  return brains.length ? [head, ...brains.map(brainLine)].join("\n") : head.replace("Brains", "Brain");
}

/** The brain glyph: one colour, or split green (left) / red (right) when some brains are down. */
function BrainGlyph({ aggregate }: { aggregate: BrainsAggregate }) {
  if (aggregate !== "mixed") {
    return <Brain data-aggregate={aggregate} className={clsx("w-3.5 h-3.5", AGGREGATE[aggregate].color)} />;
  }
  return (
    <span data-aggregate="mixed" className="relative inline-block w-3.5 h-3.5">
      <Brain aria-hidden className="absolute inset-0 w-3.5 h-3.5 text-emerald-400" style={{ clipPath: "inset(0 50% 0 0)" }} />
      <Brain aria-hidden className="absolute inset-0 w-3.5 h-3.5 text-red-400" style={{ clipPath: "inset(0 0 0 50%)" }} />
    </span>
  );
}

/**
 * The status of every brain the caller can reach, as one icon: green when all
 * are connected, half green / half red when some are down, red when all are.
 * `onClick` opens the brain status (and, for super admins, configuration) page.
 */
export function BrainHealthIndicator({ compact = false, onClick, active = false }: {
  compact?: boolean;
  onClick?: () => void;
  /** The view it opens is showing: a click closes it. */
  active?: boolean;
}) {
  const overview = useBrainsOverview(BRAIN_REFRESH_MS);
  if (overview === null) return null;
  const aggregate = aggregateBrains(overview);
  const title = brainsTitle(overview);
  const { label, color } = AGGREGATE[aggregate];
  if (compact) {
    if (onClick) {
      return (
        <button type="button" onClick={onClick} title={`${title}\n— ${active ? "close" : "open"} the brain status`}
          aria-label={label} aria-pressed={active} data-testid="brain-health" data-status={aggregate}
          className={clsx("flex items-center justify-center w-9 h-9 rounded-lg hover:bg-slate-800", active && "bg-slate-800")}>
          <BrainGlyph aggregate={aggregate} />
        </button>
      );
    }
    return (
      <span title={title} aria-label={label} data-testid="brain-health" data-status={aggregate}
        className="flex items-center justify-center w-9 h-9">
        <BrainGlyph aggregate={aggregate} />
      </span>
    );
  }
  return (
    <div title={title} data-testid="brain-health" data-status={aggregate} className="flex items-center gap-1.5">
      <BrainGlyph aggregate={aggregate} />
      <span className={clsx("text-[10px]", color)}>{label}</span>
    </div>
  );
}

/**
 * None / Read only / Read & write, with a one-line hint. Stays editable when
 * gbrain is not configured — the setting is stored for when it is.
 */
export function BrainAccessSelect({
  value, onChange, hint, disabled, className, hintClassName,
}: {
  value: BrainAccess;
  onChange: (v: BrainAccess) => void;
  hint: string;
  disabled?: boolean;
  className?: string;
  hintClassName?: string;
}) {
  const health = useBrainHealth();
  const notConfigured = health?.status === "not_configured";
  return (
    <>
      <select
        aria-label="Brain access"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(brainAccessOf(e.target.value))}
        className={clsx(className, notConfigured && "opacity-60")}
      >
        {BRAIN_ACCESS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <p className={clsx("text-[10px] text-slate-500", hintClassName)}>
        {hint}
        {notConfigured && <span className="block text-slate-600">gbrain not configured on this backend</span>}
      </p>
    </>
  );
}

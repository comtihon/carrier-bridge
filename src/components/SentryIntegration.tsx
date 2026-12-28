"use client";

/**
 * Sentry integration: the status icon beside the backend and brain status,
 * the shared health hook the workflow editor uses to offer the Sentry nodes,
 * and the Sentry glyph.
 *
 * The icon only appears once Sentry is configured on the backend: green when
 * carrier can read the organization with its token, red when it cannot.
 */

import React, { useEffect, useState } from "react";
import { clsx } from "clsx";
import { checkSentryHealth, type SentryHealth } from "@/lib/api";

export const SENTRY_REFRESH_MS = 60_000;

/** Step types that only exist with the Sentry integration. */
export const SENTRY_STEP_TYPES = ["sentry_trigger", "sentry"] as const;

export function isSentryStep(type: string | undefined): boolean {
  return (SENTRY_STEP_TYPES as readonly string[]).includes(type ?? "");
}

/** The Sentry glyph (Simple Icons, CC0), sized and coloured by className. */
export function SentryIcon({ className, title }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true} aria-label={title}>
      {title && <title>{title}</title>}
      <path d="M13.91 2.505c-.873-1.448-2.972-1.448-3.844 0L6.904 7.92a15.478 15.478 0 0 1 8.53 12.811h-2.221A13.301 13.301 0 0 0 5.784 9.814l-2.926 5.06a7.65 7.65 0 0 1 4.435 5.848H2.194a.365.365 0 0 1-.298-.534l1.413-2.402a5.16 5.16 0 0 0-1.614-.913L.296 19.275a2.182 2.182 0 0 0 .812 2.999 2.24 2.24 0 0 0 1.086.288h6.983a9.322 9.322 0 0 0-3.845-8.318l1.11-1.922a11.47 11.47 0 0 1 4.95 10.24h5.915a17.242 17.242 0 0 0-7.885-15.28l2.244-3.845a.37.37 0 0 1 .504-.13c.255.14 9.75 16.708 9.928 16.9a.365.365 0 0 1-.327.543h-2.287c.029.612.029 1.223 0 1.831h2.297a2.206 2.206 0 0 0 1.922-3.31z" />
    </svg>
  );
}

// One poll shared by every consumer (dock icon, palette, settings screen), so
// opening the editor does not add requests, and saving settings can refresh
// all of them at once.
type Listener = (h: SentryHealth) => void;
const listeners = new Set<Listener>();
let current: SentryHealth | null = null;
let timer: ReturnType<typeof setInterval> | undefined;

/** Re-check now (e.g. after the settings changed) and tell every consumer. */
export async function refreshSentryHealth(): Promise<SentryHealth> {
  const h = await checkSentryHealth();
  current = h;
  listeners.forEach((l) => l(h));
  return h;
}

/** Test hook: forget the shared state between tests. */
export function resetSentryHealthForTests(): void {
  listeners.clear();
  current = null;
  if (timer) clearInterval(timer);
  timer = undefined;
}

/** The Sentry status; `null` until the first answer arrives. */
export function useSentryHealth(): SentryHealth | null {
  const [health, setHealth] = useState<SentryHealth | null>(current);
  useEffect(() => {
    listeners.add(setHealth);
    if (current === null) void refreshSentryHealth();
    else setHealth(current);
    if (!timer) timer = setInterval(() => { void refreshSentryHealth(); }, SENTRY_REFRESH_MS);
    return () => {
      listeners.delete(setHealth);
      if (listeners.size === 0 && timer) {
        clearInterval(timer);
        timer = undefined;
      }
    };
  }, []);
  return health;
}

/** Sentry nodes are offered once the backend has a Sentry configuration. */
export function sentryConnected(health: SentryHealth | null): boolean {
  return health?.status === "ok" || health?.status === "unavailable";
}

function present(health: SentryHealth): { title: string; color: string } {
  if (health.status === "ok") {
    return { title: health.detail ? `Sentry: connected — ${health.detail}` : "Sentry: connected", color: "text-emerald-400" };
  }
  return {
    title: health.detail ? `Sentry: unavailable — ${health.detail}` : "Sentry: unavailable",
    color: "text-red-400",
  };
}

/** Dock icon. Renders nothing until Sentry is configured. */
export function SentryHealthIndicator({ onClick, active = false }: {
  onClick?: () => void;
  /** Its Administration tab is open: a click closes it. */
  active?: boolean;
}) {
  const health = useSentryHealth();
  if (!health || !sentryConnected(health)) return null;
  const { title, color } = present(health);
  const icon = <SentryIcon className={clsx("w-3.5 h-3.5", color)} />;
  if (onClick) {
    return (
      <button type="button" title={active ? `${title}\n— close the Sentry settings` : title} onClick={onClick}
        aria-label={`${active ? "Close" : "Open"} Sentry settings — ${title}`} aria-pressed={active}
        data-testid="sentry-health" data-status={health.status}
        className={clsx("flex items-center justify-center w-9 h-9 rounded-sm hover:bg-slate-800", active && "bg-slate-800")}>
        {icon}
      </button>
    );
  }
  return (
    <span title={title} data-testid="sentry-health" data-status={health.status}
      className="flex items-center justify-center w-9 h-9">
      {icon}
    </span>
  );
}

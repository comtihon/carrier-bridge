"use client";

import { useState } from "react";
import { isSuperAdmin } from "@/lib/api";
import { setCleanPin } from "@/lib/autocleanApi";
import type { ItemSource } from "@/lib/types";
import { useCleanPins } from "@/hooks/useAutoclean";
import { useCurrentUser } from "./Visibility";

/**
 * "Never clean" for one script or agent: takes effect at once, apart from the
 * editor's Save. For super admins; not for what the cleanup leaves alone anyway.
 */
export function NeverCleanToggle({ kind, item }: {
  kind: "script" | "agent";
  item: { id: string; source?: ItemSource | null; builtin?: boolean; managed_by?: string | null };
}) {
  const me = useCurrentUser();
  const safe = !!item.source || !!item.builtin || !!item.managed_by;
  const { data: pins, mutate } = useCleanPins(isSuperAdmin(me) && !safe);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!pins) return null;
  const pinned = pins.some((pin) => pin.kind === kind && pin.id === item.id);

  async function toggle() {
    setBusy(true);
    setError(null);
    try {
      await setCleanPin(kind, item.id, !pinned);
      await mutate();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-2">
      <label className="flex items-center gap-2 text-xs text-slate-300">
        <input type="checkbox" checked={pinned} disabled={busy} onChange={() => void toggle()} className="accent-emerald-500" />
        <span>Never clean <span className="text-slate-500">— the automatic cleanup leaves this {kind} alone. Applies at once</span></span>
      </label>
      {error && <p role="alert" className="text-[11px] text-red-400">{error}</p>}
    </div>
  );
}

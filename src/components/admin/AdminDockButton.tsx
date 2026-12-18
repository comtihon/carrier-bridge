"use client";

import { clsx } from "clsx";
import { ShieldCheck } from "lucide-react";
import { isSuperAdmin, type CurrentUser } from "@/lib/api";

/**
 * Entry to the Administration view at the bottom of the dock. Rendered only
 * for super admins (the same `isSuperAdmin` check `AdminView` gates on);
 * everyone else sees nothing. ShieldCheck matches the Administration header
 * and is distinct from the Approvals panel's ShieldAlert.
 */
export function AdminDockButton({ me, active = false, onOpen }: {
  me: CurrentUser | null | undefined;
  /** The Administration view is open in the centre pane: a click closes it. */
  active?: boolean;
  onOpen: () => void;
}) {
  if (!isSuperAdmin(me)) return null;
  return (
    <button type="button" onClick={onOpen} title={active ? "Close administration" : "Administration"} aria-label="Administration"
      aria-pressed={active}
      className={clsx(
        "flex items-center justify-center w-9 h-9 rounded-lg transition-colors",
        active ? "bg-slate-800 text-emerald-300" : "text-slate-500 hover:text-emerald-300 hover:bg-slate-800",
      )}>
      <ShieldCheck className="w-5 h-5" />
    </button>
  );
}

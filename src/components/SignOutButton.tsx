"use client";

import { useState } from "react";
import { LogOut } from "lucide-react";
import { AUTH_ENABLED } from "@/lib/config";
import { signOut } from "@/lib/oidc";
import { ConfirmDialog } from "./chat/ConfirmDialog";

/** At the very bottom of the rail; nothing where sign-in is off. */
export function SignOutButton() {
  const [asking, setAsking] = useState(false);
  if (!AUTH_ENABLED) return null;
  return (
    <>
      <button type="button" onClick={() => setAsking(true)} title="Sign out" aria-label="Sign out"
        className="flex items-center justify-center w-9 h-9 rounded-lg text-slate-500 hover:text-white hover:bg-slate-800 transition-colors">
        <LogOut className="w-5 h-5" />
      </button>
      {asking && (
        <ConfirmDialog title="Sign out?" confirm="Sign out" onConfirm={signOut} onClose={() => setAsking(false)}>
          This signs you out in all tabs of this browser. What you have typed and not saved is lost.
        </ConfirmDialog>
      )}
    </>
  );
}

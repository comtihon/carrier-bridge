"use client";

import { useState } from "react";
import { login } from "@/lib/oidc";

function SignInButton({ children }: { children: React.ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function signIn() {
    setBusy(true);
    setFailed(false);
    try {
      await login();
    } catch {
      setFailed(true);
    }
    // Also after the browser's Back from the provider's page.
    setBusy(false);
  }

  return (
    <>
      <button type="button" onClick={() => void signIn()} disabled={busy}
        className="shrink-0 px-3 py-1.5 text-xs rounded-lg bg-emerald-700 text-white hover:bg-emerald-600 disabled:opacity-50 transition-colors">
        {children}
      </button>
      {failed && <p className="text-xs text-red-300">The sign-in service cannot be reached. Try again in a moment.</p>}
    </>
  );
}

/** Above everything, dialogs too, but the page stays usable: there may be text on it to save. */
export function SignInEnded() {
  return (
    <div role="alert"
      className="fixed top-3 left-1/2 -translate-x-1/2 z-100 w-max max-w-[calc(100vw-1.5rem)] flex flex-wrap items-center gap-3 px-4 py-3 rounded-xl border border-amber-700 bg-slate-900 shadow-2xl">
      <div>
        <p className="text-sm font-medium text-amber-200">Your sign-in has ended</p>
        <p className="text-xs text-slate-400">Signing in reloads this page. Copy what you have typed and not saved first.</p>
      </div>
      <SignInButton>Sign in again</SignInButton>
    </div>
  );
}

/** In place of the app, after signing out. */
export function SignedOut() {
  return (
    <main className="h-screen flex flex-col items-center justify-center gap-4">
      <h1 className="text-sm text-slate-300">You are signed out</h1>
      <SignInButton>Sign in</SignInButton>
    </main>
  );
}

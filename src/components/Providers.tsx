"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import {
  getSignInStatus, getUserManager, keepSignedIn, login, resumeSignIn, returnHash, subscribeSignIn,
} from "@/lib/oidc";
import { AUTH_ENABLED } from "@/lib/config";
import { initSentry } from "@/lib/sentry";
import { SignedOut, SignInEnded } from "./SignInNotice";

type AuthState = "loading" | "authenticated" | "redirecting";

const noSubscription = () => () => {};

export function Providers({ children }: { children: React.ReactNode }) {
  const [authState, setAuthState] = useState<AuthState>(
    AUTH_ENABLED ? "loading" : "authenticated"
  );

  // The prerendered page knows nothing of config.js, so it cannot tell whether
  // sign-in is on. The first render in the browser has to match it: empty.
  const hydrated = useSyncExternalStore(noSubscription, () => true, () => false);

  const signIn = useSyncExternalStore(subscribeSignIn, getSignInStatus, getSignInStatus);

  // Error reporting starts before auth so login failures are reported too.
  // No-op (and no SDK download) unless config.js sets a Sentry DSN.
  useEffect(() => {
    void initSentry();
  }, []);

  useEffect(() => {
    if (!AUTH_ENABLED) return;

    async function initAuth() {
      if (window.location.pathname === "/callback") {
        let hash = "";
        try {
          const user = await getUserManager().signinRedirectCallback();
          hash = returnHash(user?.state);
        } catch {
          // ignore — may have already been processed
        }
        window.location.replace(`/${hash}`);
        return;
      }

      if (await resumeSignIn()) {
        setAuthState("authenticated");
      } else {
        setAuthState("redirecting");
        await login();
      }
    }

    initAuth();
  }, []);

  useEffect(() => {
    if (AUTH_ENABLED && authState === "authenticated") return keepSignedIn();
  }, [authState]);

  if (!hydrated || authState === "loading" || authState === "redirecting") {
    return null;
  }

  if (signIn === "signed-out") return <SignedOut />;
  return (
    <>
      {signIn === "ended" && <SignInEnded />}
      {children}
    </>
  );
}

"use client";

import { Chat } from "carrier-chat";
import "carrier-chat/styles.css";
import { SESSIONS_BASE_URL, type SessionView } from "@/lib/agentSessionsApi";
import { getAccessToken } from "@/lib/oidc";

const getToken = async () => (await getAccessToken()) ?? null;

/** A link into this Bridge, such as `#run=<id>`, opens here; any other one in a new tab. */
export function openInBridge(href: string): boolean {
  const { origin, pathname, hash } = new URL(href);
  if (origin !== window.location.origin || pathname !== window.location.pathname || !hash) return false;
  window.location.hash = hash;
  return true;
}

/** The chat package as Bridge uses it. Import it lazily: it is big, and most visits do not need it. */
export default function SessionChat({ sessionId, onSessionChanged }: {
  sessionId: string;
  onSessionChanged: (session: SessionView) => void;
}) {
  return (
    <Chat sessionId={sessionId} baseUrl={SESSIONS_BASE_URL} getToken={getToken}
      theme="dark" locale={navigator.language} onOpenLink={openInBridge} onSessionChanged={onSessionChanged} />
  );
}

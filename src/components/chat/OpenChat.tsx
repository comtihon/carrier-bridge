"use client";

import { Chat, NewChat } from "carrier-chat";
import "carrier-chat/styles.css";
import { CHAT_BASE_URL, type Capabilities, type Draft, type SessionView, type Team, type Visibility } from "@/lib/chatSessionsApi";
import { getAccessToken } from "@/lib/oidc";
import { RUN_HASH_PREFIX, runIdFromHash } from "@/lib/runDeepLink";
import { useShellNav } from "../shell/nav";

const getToken = async () => (await getAccessToken()) ?? null;
const host = { baseUrl: CHAT_BASE_URL, getToken, theme: "dark" } as const;

/** A link into this Bridge, such as `#session=<id>`, opens here; any other one in a new tab. */
export function openInBridge(href: string, openRun: (runId: string) => void): boolean {
  const { origin, pathname, hash } = new URL(href);
  if (origin !== window.location.origin || pathname !== window.location.pathname || !hash) return false;
  const run = runIdFromHash(hash);
  if (run) openRun(run);
  else window.location.hash = hash;
  return true;
}

/** What is typed and not sent, kept until the page is reloaded. */
function useKeptText(key: string) {
  const { screenState } = useShellNav();
  const kept = screenState.get(key) as { text: string; isNote: boolean } | undefined;
  return {
    initialText: kept?.text,
    isInitialNote: kept?.isNote,
    onTextChange: (text: string, isNote: boolean) => { screenState.set(key, { text, isNote }); },
  };
}

// The chat package as Bridge uses it. Import this file lazily: it is big, and most visits do not need it.

export function OpenChat({ sessionId, capabilities, hasFocus, onSessionChanged, onLost, onDraft, onSettled }: {
  sessionId: string;
  capabilities: Capabilities | undefined;
  hasFocus: boolean;
  onSessionChanged: (session: SessionView) => void;
  onLost: () => void;
  onDraft: (draft: Draft) => void;
  onSettled: () => void;
}) {
  const { openItem } = useShellNav();
  const { origin, pathname } = window.location;
  return (
    <Chat {...host} {...useKeptText(`chat.text.${sessionId}`)} sessionId={sessionId} capabilities={capabilities} locale={navigator.language} hasFocus={hasFocus}
      runUrl={`${origin}${pathname}${RUN_HASH_PREFIX}`}
      onOpenLink={(href) => openInBridge(href, (id) => openItem({ kind: "run", id }))}
      onSessionChanged={onSessionChanged} onLost={onLost} onDraft={onDraft} onSettled={onSettled} />
  );
}

export function BeginChat({ visibilities, teams, canWork, onBegun }: {
  visibilities: Visibility[];
  teams: Team[] | undefined;
  canWork: boolean;
  onBegun: (session: SessionView) => void;
}) {
  return <NewChat {...host} {...useKeptText("chat.text.new")} visibilities={visibilities} teams={teams} canWork={canWork} onBegun={onBegun} />;
}

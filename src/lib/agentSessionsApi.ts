/**
 * Agent sessions: long work with one agent on a connected machine (`/chat2`).
 * `packages/chat` shows one of them and talks to its routes itself. Not the
 * Copilot, whose threads are in `chatApi.ts`.
 */
import type { AgentOffer, SessionView, Snapshot } from "carrier-chat/client";
import { isApiStatus, request } from "./api";
import { BACKEND_URL } from "./config";

// Types only: the package itself is loaded with the first open session.
export type { AgentOffer, SessionState, SessionView } from "carrier-chat/client";

/** Where the chat package finds its routes. */
export const SESSIONS_BASE_URL = `${BACKEND_URL}/api/v1/chat2`;

/** What the backend can do with sessions; nothing when the caller has none: not allowed, or too old a backend. One where they are switched off lists nothing itself. */
export async function getSessionFeatures(): Promise<string[]> {
  try {
    return (await request<{ features?: string[] }>("/chat2/capabilities")).features ?? [];
  } catch (err) {
    if ([403, 404].some((status) => isApiStatus(err, status))) return [];
    throw err;
  }
}

/** The caller's sessions, those that need them first. */
export async function listAgentSessions(): Promise<SessionView[]> {
  return request<SessionView[]>("/chat2/sessions");
}

export async function listSessionAgents(): Promise<AgentOffer[]> {
  return request<AgentOffer[]>("/chat2/agents");
}

export interface NewAgentSession {
  /** The same for every repeat of one request, which then makes one session. */
  op_id: string;
  title: string;
  goal?: string;
  agent: { id: string; model?: string };
}

export async function createAgentSession(session: NewAgentSession): Promise<SessionView> {
  return (await request<Snapshot>("/chat2/sessions", { method: "POST", body: JSON.stringify(session) })).session;
}

const sessionPath = (id: string) => `/chat2/sessions/${encodeURIComponent(id)}`;

export async function renameAgentSession(id: string, title: string): Promise<SessionView> {
  return request<SessionView>(sessionPath(id), { method: "PATCH", body: JSON.stringify({ title }) });
}

/** The agent ends; what was written stays readable. */
export async function closeAgentSession(id: string): Promise<void> {
  await request<void>(sessionPath(id), { method: "DELETE" });
}

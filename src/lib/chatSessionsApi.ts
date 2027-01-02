/**
 * The caller's chats (`/chat2`; "sessions" there). `packages/chat` shows one of
 * them, or begins one, and talks to its routes itself. What the chat had before,
 * and what is around it, is in `chatApi.ts`.
 */
import type { Capabilities, SessionView } from "carrier-chat/client";
import { isApiStatus, request } from "./api";
import { BACKEND_URL } from "./config";

// Types only: the package itself is loaded with the first open chat.
export type { Capabilities, Draft, SessionState, SessionView, Team, Visibility } from "carrier-chat/client";

/** Where the chat package finds its routes. */
export const CHAT_BASE_URL = `${BACKEND_URL}/api/v1/chat2`;

/** What the backend can do; nothing when the caller has no chat: not allowed, or too old a backend. One where it is switched off lists nothing itself. */
export async function getChatCapabilities(): Promise<Capabilities> {
  try {
    return await request<Capabilities>("/chat2/capabilities");
  } catch (err) {
    if ([403, 404].some((status) => isApiStatus(err, status))) return { user_id: null, features: [] };
    throw err;
  }
}

/** Those that need the caller first; also those others have shared with them. */
export async function listChats(): Promise<SessionView[]> {
  return request<SessionView[]>("/chat2/sessions");
}

const sessionPath = (id: string) => `/chat2/sessions/${encodeURIComponent(id)}`;

export async function renameChat(id: string, title: string): Promise<SessionView> {
  return request<SessionView>(sessionPath(id), { method: "PATCH", body: JSON.stringify({ title }) });
}

/** What was written stays readable. */
export async function endChat(id: string): Promise<void> {
  await request<void>(sessionPath(id), { method: "DELETE" });
}

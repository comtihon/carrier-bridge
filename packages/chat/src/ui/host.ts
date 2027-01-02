import { createContext, use } from "react";
import type { ChatStore, Team, Visibility } from "../client";

export interface ChatContext {
  store: ChatStore;
  formatTime: (at: string) => string;
  /** `true` when the host opened the link itself. */
  openLink: (href: string) => boolean;
  /** The address of a run; `undefined` when the host has none. */
  runLink: (run: string) => string | undefined;
  /** The id of the user, when it is known. */
  me: string | null;
  /** Why the user may not answer or write to the AI; `null` when they may. */
  cannotAct: string | null;
  /** Who the user may open a session to. */
  visibilities: readonly Visibility[];
  teams: readonly Team[];
}

export const ChatContext = createContext<ChatContext | null>(null);

export function useChat(): ChatContext {
  const context = use(ChatContext);
  if (!context) throw new Error("useChat outside of <Chat>");
  return context;
}

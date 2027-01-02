import { createContext, use } from "react";
import type { ChatStore } from "../client";

export interface ChatContext {
  store: ChatStore;
  formatTime: (at: string) => string;
  /** `true` when the host opened the link itself. */
  openLink: (href: string) => boolean;
  /** The address of a run; `undefined` when the host has none. */
  runLink: (run: string) => string | undefined;
}

export const ChatContext = createContext<ChatContext | null>(null);

export function useChat(): ChatContext {
  const context = use(ChatContext);
  if (!context) throw new Error("useChat outside of <Chat>");
  return context;
}

"use client";

import type { ChatAvailability } from "@/hooks/useChatSessions";
import { LazyPart } from "./LazyPart";

/** What needs the chat, or why there is none. */
export function ChatGate({ availability: { available, error, retry }, children }: {
  availability: ChatAvailability;
  children: React.ReactNode;
}) {
  if (error !== null) {
    return (
      <p role="alert" className="p-4 text-center text-sm wrap-break-word text-red-400">
        Could not load the chat: {error}{" "}
        <button type="button" onClick={retry} className="text-sky-400 hover:underline">Try again</button>
      </p>
    );
  }
  if (available === false) {
    return <p role="alert" className="p-4 text-center text-sm text-slate-300">The chat is not switched on for this deployment.</p>;
  }
  return available && <LazyPart>{children}</LazyPart>;
}

"use client";

import { useEffect, useRef } from "react";
import { useEarlierChat, type ChatAvailability } from "@/hooks/useChatSessions";
import { Markdown } from "../Markdown";
import { ChatGate } from "./ChatGate";
import { ChatToolbar } from "./ChatToolbar";

export const earlierTitle = (title: string | null | undefined) => title?.trim() || "Chat without a name";

/** A conversation from before the chat had sessions: to read, not to go on with. */
export function EarlierChatScreen({ threadId, availability, onBack }: {
  threadId: string;
  availability: ChatAvailability;
  onBack: () => void;
}) {
  const screenRef = useRef<HTMLElement>(null);
  useEffect(() => { screenRef.current?.focus(); }, []);
  return (
    <section ref={screenRef} tabIndex={-1} aria-label="Earlier chat" className="flex min-h-0 flex-1 flex-col focus:outline-hidden">
      <ChatToolbar onBack={onBack} />
      <ChatGate availability={availability}><Conversation threadId={threadId} /></ChatGate>
    </section>
  );
}

function Conversation({ threadId }: { threadId: string }) {
  const { thread, error, reload } = useEarlierChat(threadId);
  if (error !== null) {
    return (
      <p role="alert" className="p-4 text-center text-sm wrap-break-word text-red-400">
        Could not load this chat: {error}{" "}
        <button type="button" onClick={() => void reload()} className="text-sky-400 hover:underline">Try again</button>
      </p>
    );
  }
  if (!thread) return <p role="status" className="p-4 text-center text-xs text-slate-500">Loading…</p>;
  const messages = thread.messages.filter(({ role, content }) => content && (role === "user" || role === "assistant"));
  return (
    <div tabIndex={0} role="region" aria-label="Conversation" className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
      <div className="mx-auto max-w-3xl space-y-3">
        <h2 className="text-sm font-semibold text-white wrap-break-word">{earlierTitle(thread.title)}</h2>
        <p className="text-xs text-slate-500">This chat can only be read. Start a new one to go on.</p>
        {messages.map(({ role, content }, at) => (
          <article key={at} aria-label={role === "user" ? "You" : "Assistant"}
            className={role === "user"
              ? "ml-[10%] rounded-xl bg-slate-800 px-3 py-2 text-xs text-slate-100 whitespace-pre-wrap wrap-break-word"
              : "wrap-break-word"}>
            {role === "user" ? content : <Markdown>{content}</Markdown>}
          </article>
        ))}
        {thread.questions?.map((question) => (
          <p key={question} className="text-xs text-slate-200 wrap-break-word">Not answered: {question}</p>
        ))}
      </div>
    </div>
  );
}

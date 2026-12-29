"use client";

import { useState } from "react";
import { useChatThreads } from "@/hooks/useChatThreads";
import { createChatThread } from "@/lib/chatApi";
import { useLiveThreads } from "./chatContext";

/** Begins a conversation; one that was begun and never used is taken again. */
export function useNewThread(onOpen: (threadId: string) => void) {
  const { threads, reload } = useChatThreads();
  const unused = useLiveThreads(threads).find((t) => t.status === "not_started");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    if (unused) return onOpen(unused.id);
    setBusy(true);
    setError(null);
    try {
      const thread = await createChatThread();
      await reload((before) => [thread, ...(before ?? [])], { revalidate: false });
      onOpen(thread.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start a thread");
    } finally {
      setBusy(false);
    }
  }

  return { start: () => void start(), busy, error };
}

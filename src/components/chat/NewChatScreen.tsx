"use client";

import { lazy } from "react";
import { useStoreSession, type ChatAvailability } from "@/hooks/useChatSessions";
import { ChatGate } from "./ChatGate";
import { ChatToolbar } from "./ChatToolbar";
import { UsageNotice, UsageOverview } from "./UsageNotice";

const BeginChat = lazy(async () => ({ default: (await import("./OpenChat")).BeginChat }));

/** An empty chat; it exists once the first message is sent. */
export function NewChatScreen({ availability, onBegun, onBack }: {
  availability: ChatAvailability;
  onBegun: (id: string) => void;
  onBack: () => void;
}) {
  const storeSession = useStoreSession();
  return (
    <section aria-label="Chat" className="flex min-h-0 flex-1 flex-col">
      {availability.available && (
        <>
          <ChatToolbar onBack={onBack} />
          <div className="flex shrink-0 flex-col items-center gap-3 px-3 empty:hidden not-empty:py-3">
            <UsageNotice />
            <UsageOverview />
          </div>
        </>
      )}
      <div className="min-h-0 flex-1">
        <ChatGate availability={availability}>
          <BeginChat visibilities={availability.visibilities} teams={availability.capabilities?.teams} canWork={availability.canWork}
            onBegun={(session) => { storeSession(session); onBegun(session.id); }} />
        </ChatGate>
      </div>
    </section>
  );
}

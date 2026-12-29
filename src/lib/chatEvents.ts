/** The events of `POST /chat` and `/chat/resume`: one `data: {json}` line each. */
import type { DraftChange, UsageStanding } from "./chatApi";

export type ChatEvent =
  | { type: "token"; content: string }
  | { type: "workflow_started"; workflow_id: string; workflow_name: string; run_id: string }
  | { type: "ask_context"; questions: string[]; thread_id: string }
  | { type: "workflow_draft"; workflow_id: string; is_new: boolean; revision: number; message: string;
      changes: DraftChange[]; definition: Record<string, unknown> }
  | { type: "usage_warning"; usage: UsageStanding[] }
  | { type: "done"; thread_id: string }
  | { type: "error"; message: string; code?: string; resets_at?: string; usage?: UsageStanding };

/** The event of one line; null for keep-alives (`:`), blank lines and anything unreadable. */
export function parseEventLine(line: string): ChatEvent | null {
  if (!line.startsWith("data:")) return null;
  try {
    const event: unknown = JSON.parse(line.slice(5));
    return typeof event === "object" && event !== null && "type" in event ? event as ChatEvent : null;
  } catch {
    return null;
  }
}

/** Events as they arrive, whatever the pieces the bytes come in. */
export async function* readChatEvents(stream: ReadableStream<Uint8Array>): AsyncGenerator<ChatEvent> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      rest += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = rest.split("\n");
      rest = done ? "" : lines.pop() ?? "";
      for (const line of lines) {
        const event = parseEventLine(line);
        if (event) yield event;
      }
      if (done) return;
    }
  } finally {
    reader.releaseLock();
  }
}

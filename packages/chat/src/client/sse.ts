export interface SseMessage {
  id: string | null;
  data: string;
}

/**
 * The messages of a server-sent event stream, all that came together at once.
 * EventSource is no option: it cannot send the authorization header.
 */
export async function* readSse(body: ReadableStream<Uint8Array>): AsyncGenerator<SseMessage[]> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  let id: string | null = null;
  let data: string[] = [];
  try {
    for (;;) {
      const chunk = await reader.read();
      // An unfinished message at the end is incomplete, and comes again.
      if (chunk.done) return;
      const lines = (rest + decoder.decode(chunk.value, { stream: true })).split("\n");
      rest = lines.pop() ?? "";
      const messages: SseMessage[] = [];
      for (const raw of lines) {
        const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
        if (line === "") {
          if (data.length > 0) messages.push({ id, data: data.join("\n") });
          data = [];
          continue;
        }
        const colon = line.indexOf(":");
        const field = colon < 0 ? line : line.slice(0, colon);
        const value = colon < 0 ? "" : line.slice(colon + 1).replace(/^ /, "");
        if (field === "data") data.push(value);
        else if (field === "id") id = value;
      }
      if (messages.length > 0) yield messages;
    }
  } finally {
    // Also when the consumer stops early: frees the connection.
    await reader.cancel().catch(() => undefined);
  }
}

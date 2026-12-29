import { describe, expect, it } from "vitest";
import { readChatEvents, type ChatEvent } from "./chatEvents";

function streamOf(bytes: Uint8Array, size: number): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += size) controller.enqueue(bytes.slice(i, i + size));
      controller.close();
    },
  });
}

async function read(text: string, size: number) {
  const events: ChatEvent[] = [];
  for await (const event of readChatEvents(streamOf(new TextEncoder().encode(text), size))) events.push(event);
  return events;
}

describe("readChatEvents", () => {
  const text = ': keep-alive\n\ndata: {"type":"token","content":"Grüße"}\n\ndata: not json\n\n: ping\ndata: {"type":"done","thread_id":"t"}';

  it.each([1, 7, 1000])("reads events cut into pieces of %i bytes, skipping keep-alives and junk", async (size) => {
    expect(await read(text, size)).toEqual([{ type: "token", content: "Grüße" }, { type: "done", thread_id: "t" }]);
  });
});

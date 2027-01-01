import { useState, type ReactNode } from "react";
import type { Entry } from "../client";
import { useChat } from "./host";
import { useAction } from "./use-action";

/** `children` is what the entry has; the rest of a long text comes on click. */
export function LongText({ entry, children }: { entry: Entry; children: ReactNode }) {
  const { store } = useChat();
  const { isBusy, error, run } = useAction();
  const [whole, setWhole] = useState<{ key: string; size: number; text: string } | null>(null);
  const { blob } = entry;
  if (!blob) return children;
  // With another key it is another text; with another size, the same one has grown.
  const loaded = whole?.key === blob.key ? whole : null;
  const shown = loaded ? <pre className="cc-output">{loaded.text}</pre> : children;
  if (loaded?.size === blob.size) return shown;
  const label = loaded ? "Show what was added" : `Show all (${Math.ceil(blob.size / 1024)} KB)`;
  return (
    <>
      {shown}
      <button
        type="button"
        disabled={isBusy}
        onClick={() =>
          void run(async () => {
            setWhole({ ...blob, text: await store.wholeText(entry.id) });
          })
        }
      >
        {isBusy ? "Loading…" : label}
      </button>
      {error !== null && <p role="alert">{error}</p>}
    </>
  );
}

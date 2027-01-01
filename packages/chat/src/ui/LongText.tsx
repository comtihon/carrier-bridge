import { useState, type ReactNode } from "react";
import type { Entry } from "../client";
import { useChat } from "./host";
import { useAction } from "./use-action";

/** `children` is what the entry has; the rest of a long text comes on click. */
export function LongText({ entry, children }: { entry: Entry; children: ReactNode }) {
  const { store } = useChat();
  const { isBusy, error, run } = useAction();
  const [whole, setWhole] = useState<{ key: string; text: string } | null>(null);
  const { blob } = entry;
  if (!blob) return children;
  // Another key: the text has changed since.
  if (whole?.key === blob.key) return <pre className="cc-output">{whole.text}</pre>;
  return (
    <>
      {children}
      <button
        type="button"
        disabled={isBusy}
        onClick={() =>
          void run(async () => {
            setWhole({ key: blob.key, text: await store.wholeText(entry.id) });
          })
        }
      >
        {isBusy ? "Loading…" : `Show all (${Math.ceil(blob.size / 1024)} KB)`}
      </button>
      {error !== null && <p role="alert">{error}</p>}
    </>
  );
}

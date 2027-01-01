import { useState } from "react";
import type { MessageMode, SessionState } from "../client";
import { useChat } from "./host";
import { useAction } from "./use-action";

export function Composer({ state }: { state: SessionState }) {
  const { store } = useChat();
  const [text, setText] = useState("");
  const { isBusy, error, run } = useAction();
  const isRunning = state === "working" || state === "needs_you";
  const isEmpty = text.trim() === "";

  const send = async (mode: MessageMode) => {
    if (isEmpty || isBusy) return;
    // What was not sent stays in the field, and can be sent again.
    if (!(await run(() => store.sendMessage(text.trim(), mode)))) return;
    setText((now) => (now === text ? "" : now));
    void store.jumpToEnd();
  };

  if (state === "closed") return <p className="cc-composer cc-meta">This session is closed.</p>;
  return (
    <form
      className="cc-composer"
      onSubmit={(event) => {
        event.preventDefault();
        void send("queue");
      }}
    >
      <textarea
        aria-label="Message"
        placeholder="Message (Enter sends, Shift+Enter starts a new line)"
        rows={2}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          void send("queue");
        }}
      />
      <div className="cc-buttons">
        <button type="submit" className="cc-primary" disabled={isEmpty || isBusy}>
          {isRunning ? "Send after this turn" : "Send"}
        </button>
        {isRunning && (
          <>
            <button type="button" disabled={isEmpty || isBusy} onClick={() => void send("now")}>
              Interrupt and send
            </button>
            <button type="button" disabled={isBusy} onClick={() => void run(() => store.interrupt())}>
              Stop
            </button>
          </>
        )}
      </div>
      {error !== null && <p role="alert">{error}</p>}
    </form>
  );
}

import { useRef } from "react";
import type { MessageMode, SessionState } from "../client";
import { useChat } from "./host";
import { MessageField, useText, type TextKeeper } from "./MessageField";
import { useAction } from "./use-action";

interface ComposerProps extends TextKeeper {
  state: SessionState;
  hasFocus: boolean;
}

export function Composer({ state, hasFocus, ...keeper }: ComposerProps) {
  const { store } = useChat();
  const [text, setText] = useText(keeper);
  const typed = useRef(text);
  const { isBusy, error, run } = useAction();
  const isRunning = state === "working" || state === "needs_you";
  const isEmpty = text.trim() === "";

  const change = (next: string) => {
    typed.current = next;
    setText(next);
  };
  const send = async (mode: MessageMode) => {
    if (isEmpty || isBusy) return;
    // What was not sent stays in the field, and can be sent again.
    if (!(await run(() => store.sendMessage(text.trim(), mode)))) return;
    if (typed.current === text) change("");
    void store.jumpToEnd();
  };

  if (state === "closed") return <p className="cc-composer cc-meta">This chat is closed.</p>;
  return (
    <MessageField text={text} onChange={change} onSend={() => void send("queue")} hasFocus={hasFocus} error={error}>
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
    </MessageField>
  );
}

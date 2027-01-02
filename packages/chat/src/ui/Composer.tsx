import { useRef, useState } from "react";
import { isShared, rightsOf, type MessageMode, type SessionView } from "../client";
import { useChat } from "./host";
import { MessageField, useText, type TextKeeper } from "./MessageField";
import { useAction } from "./use-action";

interface ComposerProps extends TextKeeper {
  session: SessionView;
  /** The user has lost the session: what was typed can only be copied. */
  isLost: boolean;
  /** Messages for the other people only exist. */
  hasNotes: boolean;
  hasFocus: boolean;
}

export function Composer({ session, isLost, hasNotes, hasFocus, ...keeper }: ComposerProps) {
  const { store } = useChat();
  const [text, setText] = useText(keeper);
  const typed = useRef(text);
  const [isTicked, setTicked] = useState(keeper.isInitialNote ?? false);
  const { isBusy, error, run } = useAction();
  const { act: canAct, act_reason, note } = rightsOf(session);
  const canNote = hasNotes && note && isShared(session);
  const isRunning = session.state === "working" || session.state === "needs_you";
  const isEmpty = text.trim() === "";
  // Written as a note it stays one until the user unticks it, also when there are no notes any more.
  const isNote = canNote ? isTicked || !canAct : isTicked && !isEmpty;
  const cannotSend = isNote && !canNote;

  const change = (next: string, willBeNote = isNote) => {
    typed.current = next;
    setText(next, willBeNote);
    setTicked(willBeNote);
  };
  const send = async (mode: MessageMode) => {
    if (isEmpty || isBusy || cannotSend) return;
    const message = text.trim();
    // What was not sent stays in the field, and can be sent again.
    if (!(await run(() => (isNote ? store.addNote(message) : store.sendMessage(message, mode))))) return;
    if (typed.current === text) change("", false);
    void store.jumpToEnd();
  };

  if (isLost) {
    if (isEmpty) return null;
    const hint = "This was not sent. You can still copy it.";
    return <MessageField text={text} onChange={change} onSend={() => undefined} isLocked hint={hint} error={null} />;
  }
  if (session.state === "closed") return <p className="cc-composer cc-meta">This chat is closed.</p>;
  if (!canAct && !canNote) return <p className="cc-composer cc-meta">{act_reason ?? "You can only read this chat."}</p>;
  const hint = cannotSend
    ? "You wrote this as a note, and this chat has no notes now. Untick it to send it to the AI."
    : isShared(session) &&
      (isNote ? "Only the people in this chat see it. The AI never gets it." : "Everybody in this chat sees the answer.");
  return (
    <MessageField
      text={text}
      onChange={change}
      onSend={() => void send("queue")}
      hasFocus={hasFocus}
      isNote={isNote}
      hint={hint}
      error={error}
    >
      <button type="submit" className="cc-primary" disabled={isEmpty || isBusy || cannotSend}>
        {isNote ? "Add note" : isRunning ? "Send after this turn" : "Send"}
      </button>
      {isRunning && !isNote && (
        <button type="button" disabled={isEmpty || isBusy} onClick={() => void send("now")}>
          Interrupt and send
        </button>
      )}
      {isRunning && canAct && (
        <button type="button" disabled={isBusy} onClick={() => void run(() => store.interrupt())}>
          Stop
        </button>
      )}
      {(canNote || isNote) && (
        <label className="cc-option">
          <input
            type="checkbox"
            checked={isNote}
            disabled={!canAct || isBusy}
            onChange={(event) => {
              change(text, event.target.checked);
            }}
          />
          Skip AI reaction
        </label>
      )}
      {!canAct && <span className="cc-meta">{act_reason ?? "You cannot talk to the AI in this chat."}</span>}
    </MessageField>
  );
}

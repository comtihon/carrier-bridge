import { useEffect, useRef, useState } from "react";
import { ChatApi, SessionApi, type Host, type SessionView, type Visibility } from "../client";
import { MessageField, useText, type TextKeeper } from "./MessageField";
import { useAction } from "./use-action";

export interface NewChatProps extends Host, TextKeeper {
  /** What the backend allows (`visibility` of its capabilities). One value is no choice. */
  visibilities?: readonly Visibility[] | undefined;
  theme?: "light" | "dark";
  /** The session exists, and its first message is on its way to the assistant. */
  onBegun: (session: SessionView) => void;
}

const WHO: Record<Visibility, string> = { private: "Private", team: "Team", public: "Public" };

/** An empty chat. Its session begins with the first message, not before. */
export function NewChat({ visibilities = [], theme = "light", onBegun, ...props }: NewChatProps) {
  const { baseUrl, getToken, fetch, ...keeper } = props;
  const [text, setText] = useText(keeper);
  const [picked, setPicked] = useState<Visibility | null>(null);
  const { isBusy, error, run } = useAction();
  const [api] = useState(() => new ChatApi({ baseUrl, getToken, ...(fetch && { fetch }) }));
  /** Begun, but its message did not get there: it must not begin twice. */
  const [begun, setBegun] = useState<{ session: SessionView; api: SessionApi } | null>(null);
  /** It may have begun unheard. Asked for differently, it would begin a second time. */
  const [isUnsure, setUnsure] = useState(false);
  const isGone = useRef(false);
  useEffect(() => {
    isGone.current = false;
    return () => {
      isGone.current = true;
    };
  }, []);
  const isEmpty = text.trim() === "";
  const visibility = picked ?? (visibilities.includes("private") ? "private" : visibilities[0]);

  const send = async () => {
    if (isEmpty || isBusy) return;
    await run(async () => {
      let chat = begun;
      if (!chat) {
        const session = await api.begin(visibility).finally(() => {
          setUnsure(api.isUnsure);
        });
        chat = { session, api: new SessionApi({ baseUrl, getToken, ...(fetch && { fetch }) }, session.id) };
        setBegun(chat);
      }
      await chat.api.sendMessage(text.trim(), "queue");
      setText("");
      // Somebody who has gone elsewhere meanwhile is not called back.
      if (!isGone.current) onBegun(chat.session);
    });
  };

  return (
    <section className="carrier-chat" data-theme={theme} aria-label="New chat">
      <div className="cc-welcome">
        <h2>What can I do for you?</h2>
        <p className="cc-meta">
          Ask a question, or say what should be done. For work the assistant finds the agents itself and shows you its plan.
        </p>
      </div>
      <MessageField text={text} onChange={setText} onSend={() => void send()} hasFocus isLocked={isBusy} error={error}>
        <button type="submit" className="cc-primary" disabled={isEmpty || isBusy}>
          {isBusy ? "Sending…" : "Send"}
        </button>
        {visibilities.length > 1 && (
          <label className="cc-visibility">
            Who can see it
            <select
              value={visibility}
              disabled={isBusy || isUnsure || begun !== null}
              onChange={(event) => {
                setPicked(event.target.value as Visibility);
              }}
            >
              {visibilities.map((value) => (
                <option key={value} value={value}>
                  {WHO[value]}
                </option>
              ))}
            </select>
          </label>
        )}
      </MessageField>
    </section>
  );
}

import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ChatStore, isUnanswered, type Draft, type Host, type SessionView } from "../client";
import { Composer } from "./Composer";
import { hasPlan, Header } from "./Header";
import { ChatContext } from "./host";
import type { TextKeeper } from "./MessageField";
import { PlanPanel } from "./PlanPanel";
import { Transcript, type Target } from "./Transcript";

export interface ChatProps extends Host, TextKeeper {
  sessionId: string;
  theme?: "light" | "dark";
  /** For dates and times; the texts are English. */
  locale?: string;
  /** Return `true` when the host opened the link itself; otherwise it opens in a new tab. */
  onOpenLink?: ((href: string) => boolean) | undefined;
  /** The session was loaded, or something about it has changed. */
  onSessionChanged?: ((session: SessionView) => void) | undefined;
  /** The session began to wait for the user, or was opened while it does. */
  onNeedsYou?: ((session: SessionView) => void) | undefined;
  /** The assistant has edited a workflow draft. Only the host can show one. */
  onDraft?: ((draft: Draft) => void) | undefined;
  /**
   * The assistant has stopped working, or live changes were missed: load again
   * what it may have changed outside the session.
   */
  onSettled?: (() => void) | undefined;
  /** What comes before the id of a run in its address; without it runs are only named. */
  runUrl?: string | undefined;
  /** Put the cursor into the message field at first. */
  hasFocus?: boolean | undefined;
}

function timeFormat(locale: string | undefined): Intl.DateTimeFormat {
  const style = { dateStyle: "short", timeStyle: "short" } as const;
  try {
    return new Intl.DateTimeFormat(locale, style);
  } catch {
    // Not a language tag, such as `de_DE`: the browser's own.
    return new Intl.DateTimeFormat(undefined, style);
  }
}

/** One session. It fills its container. */
export function Chat(props: ChatProps) {
  // Another session is another chat: nothing of the old one may stay.
  return <OpenChat key={`${props.baseUrl} ${props.sessionId}`} {...props} />;
}

function OpenChat({ sessionId, theme = "light", locale, ...props }: ChatProps) {
  const { baseUrl, getToken, fetch, onOpenLink, onSessionChanged, onNeedsYou, onDraft, onSettled, runUrl } = props;
  const { initialText, onTextChange, hasFocus = false } = props;
  const host = useMemo<Host>(() => ({ baseUrl, getToken, ...(fetch && { fetch }) }), [baseUrl, getToken, fetch]);
  const [store] = useState(() => new ChatStore(host, sessionId));
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const [target, setTarget] = useState<Target | null>(null);
  const [isPlanOpen, setPlanOpen] = useState(false);

  useEffect(() => {
    store.setHost(host);
  }, [host, store]);
  const drafted = useEffectEvent((draft: Draft) => onDraft?.(draft));
  useEffect(
    () =>
      store.onDraft((draft) => {
        drafted(draft);
      }),
    [store],
  );
  const settled = useEffectEvent(() => onSettled?.());
  useEffect(
    () =>
      store.onSettled(() => {
        settled();
      }),
    [store],
  );
  useEffect(() => {
    store.start();
    return () => {
      store.stop();
    };
  }, [store]);

  const { session, plan } = state;
  const sessionChanged = useEffectEvent((changed: SessionView) => onSessionChanged?.(changed));
  useEffect(() => {
    if (session) sessionChanged(session);
  }, [session]);
  const needsYou = useEffectEvent(() => {
    if (session) onNeedsYou?.(session);
  });
  const isWaiting = session?.state === "needs_you";
  useEffect(() => {
    if (isWaiting) needsYou();
  }, [isWaiting]);

  // Hosts pass a new function each time; the transcript must not be drawn again for it.
  const latestOpenLink = useRef(onOpenLink);
  useEffect(() => {
    latestOpenLink.current = onOpenLink;
  }, [onOpenLink]);
  const openLink = useCallback((href: string) => latestOpenLink.current?.(href) ?? false, []);
  const context = useMemo<ChatContext>(() => {
    const format = timeFormat(locale);
    return {
      store,
      openLink,
      formatTime: (at) => format.format(new Date(at)),
      runLink: (run) => (runUrl === undefined ? undefined : runUrl + encodeURIComponent(run)),
    };
  }, [store, openLink, locale, runUrl]);

  const show = async (pos: number) => {
    setPlanOpen(false);
    // Work can have begun before the first entry.
    const inside = Math.max(1, Math.min(pos, state.newest));
    if (await store.jumpTo(inside)) setTarget({ pos: inside });
  };
  const showQuestion = async () => {
    const find = () => store.getState().entries.find(isUnanswered);
    // The agent waits for the answer, so the question is among the newest.
    if (!find()) await store.jumpToEnd();
    const question = find();
    if (question) await show(question.pos);
  };

  const title = session?.title ?? "";
  return (
    <ChatContext value={context}>
      <section className="carrier-chat" data-theme={theme} aria-label={title === "" ? "Chat" : title}>
        {state.connection === "missing" && <p role="alert">This chat does not exist.</p>}
        {state.connection === "offline" && <p role="alert">No connection, trying again. {state.error}</p>}
        {state.connection === "failed" && (
          <p role="alert">
            {state.error}{" "}
            <button
              type="button"
              onClick={() => {
                store.start();
              }}
            >
              Try again
            </button>
          </p>
        )}
        {state.connection === "live" && state.error !== null && <p role="alert">{state.error}</p>}
        {session && plan ? (
          <>
            <Header
              session={session}
              plan={plan}
              isPlanOpen={isPlanOpen}
              onTogglePlan={() => {
                setPlanOpen(!isPlanOpen);
              }}
              onShowQuestion={() => void showQuestion()}
            />
            <div className="cc-body">
              <Transcript state={state} target={target} />
              {hasPlan(session) && (
                <aside className="cc-plan" aria-label="Plan" data-open={isPlanOpen || undefined}>
                  <PlanPanel plan={plan} work={session.work ?? []} onShow={(pos) => void show(pos)} />
                </aside>
              )}
            </div>
            <Composer
              state={session.state}
              hasFocus={hasFocus}
              initialText={initialText}
              onTextChange={onTextChange}
            />
          </>
        ) : (
          state.connection !== "failed" && state.connection !== "missing" && <p role="status">Loading…</p>
        )}
      </section>
    </ChatContext>
  );
}

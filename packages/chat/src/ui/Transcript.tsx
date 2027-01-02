import { elementScroll, useVirtualizer } from "@tanstack/react-virtual";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { hasOlder, isShared, namesFor, newCount, personOf, WINDOW, type ChatState, type Entry, type SessionView } from "../client";
import type { Given } from "./Asked";
import { EntryView } from "./EntryView";
import { useChat } from "./host";
import { isWork } from "./plan";
import { RowBuilder, rowOf, type Row } from "./rows";
import { ToolGroup } from "./ToolCall";

/** Closer to the end than this, in pixels, is at the end. */
const AT_END = 24;
/** Load the next page this long before the edge is reached. */
const AHEAD = 600;
/** Room for what is above the first row. */
const TOP = 44;
const NO_DRAFT: readonly Given[] = [];

const toEnd = (element: Element): number => element.scrollHeight - element.clientHeight - element.scrollTop;

/** A place to go to. A new object for each time, also to the same place. */
export interface Target {
  pos: number;
}

interface TranscriptProps {
  state: ChatState;
  session: SessionView;
  target: Target | null;
}

export function Transcript({ state, session, target }: TranscriptProps) {
  const { store, me } = useChat();
  const { entries, following, loading, newest, plan } = state;
  const scroller = useRef<HTMLDivElement>(null);
  /** Where the last scrolling ended, the program's own included: only the user's counts. */
  const lastTop = useRef(0);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [drafts, setDrafts] = useState<ReadonlyMap<string, readonly Given[]>>(new Map());
  const [builder] = useState(() => new RowBuilder());
  const rows = useMemo(() => builder.build(entries, open), [builder, entries, open]);

  const works = useMemo(() => new Map(plan?.items.filter(isWork).map(({ id, title }) => [id, title])), [plan]);

  const { owner } = session;
  const nameOf = useMemo(
    () => namesFor(entries.map((entry) => personOf(entry, owner)).filter((person) => person !== null)),
    [entries, owner],
  );
  /** One's own messages say so by their look, and a private chat has nobody else to answer. */
  const byOf = (entry: Entry): string | undefined => {
    const person = personOf(entry, owner);
    if (person?.id !== me) return person ? nameOf(person) : undefined;
    return entry.kind !== "user" && isShared(session) ? "you" : undefined;
  };

  const toggle = useCallback((id: string, row: string) => {
    setOpen((now) => {
      const keys = new Set([id, row]);
      return now.has(id) ? new Set([...now].filter((key) => !keys.has(key))) : new Set([...now, ...keys]);
    });
  }, []);
  const setDraft = useCallback((entry: string, draft: Given[]) => {
    setDrafts((now) => new Map([...now, [entry, draft]]));
  }, []);

  // eslint-disable-next-line react-hooks/incompatible-library -- without the React Compiler its functions are safe
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: (index) => (isFoldable(rows[index]) ? 40 : 90),
    getItemKey: (index) => rows[index]?.key ?? index,
    // Keeps the first visible row in place when rows before it come and go.
    anchorTo: "end",
    scrollEndThreshold: AT_END,
    overscan: 6,
    paddingStart: TOP,
    paddingEnd: 12,
    scrollToFn: (offset, options, instance) => {
      elementScroll(offset, options, instance);
      if (scroller.current) lastTop.current = scroller.current.scrollTop;
    },
  });

  useLayoutEffect(() => {
    if (following) virtualizer.scrollToEnd();
  }, [following, rows, virtualizer]);

  // What is above and below the list grows too, such as by a line that says what
  // is needed. The list gets lower then, and its end would be out of sight.
  useEffect(() => {
    if (!scroller.current) return;
    const observer = new ResizeObserver(() => {
      if (store.getState().following) virtualizer.scrollToEnd();
    });
    observer.observe(scroller.current);
    return () => {
      observer.disconnect();
    };
  }, [store, virtualizer]);

  // The first page can be too short to scroll, as when it is one folded group.
  const hasError = state.error !== null;
  useEffect(() => {
    const element = scroller.current;
    if (!element || loading || hasError || !hasOlder(state) || entries.length >= WINDOW) return;
    if (entries[0]?.pos === state.stuckAt) return;
    if (element.scrollHeight <= element.clientHeight + AHEAD) void store.loadOlder();
  }, [entries, hasError, loading, rows, state, store]);

  const reached = useRef<Target | null>(null);
  useEffect(() => {
    if (!target || reached.current === target) return;
    const index = rowOf(rows, target.pos);
    if (index < 0) return;
    reached.current = target;
    virtualizer.scrollToIndex(index, {
      align: "start",
      onSettled: () => {
        scroller.current?.querySelector<HTMLElement>(`[data-index="${index}"]`)?.focus({ preventScroll: true });
        // No scrolling by the user says so when the place is at the end.
        if (scroller.current && toEnd(scroller.current) <= AT_END) store.reachEnd();
      },
    });
  }, [rows, store, target, virtualizer]);

  const onScroll = () => {
    const element = scroller.current;
    if (!element) return;
    const moved = element.scrollTop - lastTop.current;
    lastTop.current = element.scrollTop;
    const left = toEnd(element);
    if (left <= AT_END) {
      // Whoever scrolled: when rows turn out shorter, the browser moves up a
      // little, which looks like the user leaving, and the program moves back.
      if (loading !== "jump") store.reachEnd();
    } else if (moved < 0) store.leaveEnd();
    else if (moved > 0 && left < AHEAD && !following) void store.loadNewer();
    if (moved < 0 && element.scrollTop < AHEAD) void store.loadOlder();
  };

  const unread = newCount(state);
  return (
    <div className="cc-transcript">
      <div
        ref={scroller}
        className="cc-scroller"
        role="feed"
        aria-label="Conversation"
        aria-busy={loading !== null}
        tabIndex={0}
        onScroll={onScroll}
      >
        <div className="cc-sizer" style={{ height: virtualizer.getTotalSize() }}>
          <div className="cc-top">
            {hasOlder(state) ? (
              <button type="button" disabled={loading !== null} onClick={() => void store.loadOlder()}>
                {loading === "older" ? "Loading…" : "Load earlier"}
              </button>
            ) : (
              entries.length > 0 && <span className="cc-meta">Beginning of the conversation</span>
            )}
          </div>
          {virtualizer.getVirtualItems().map(({ index, key, start }) => {
            const row = rows[index];
            if (!row) return null;
            const id = row.type === "entry" ? row.entry.id : row.key;
            const by = row.type === "entry" ? byOf(row.entry) : undefined;
            return (
              <div
                key={key}
                ref={virtualizer.measureElement}
                data-index={index}
                className="cc-row"
                role="article"
                aria-posinset={row.type === "entry" ? row.entry.pos : row.entries[0]?.pos}
                aria-setsize={newest}
                aria-label={labelOf(row, by)}
                tabIndex={-1}
                style={{ transform: `translateY(${start}px)` }}
              >
                <RowView
                  row={row}
                  by={by}
                  work={row.type === "entry" ? works.get(row.entry.plan_item ?? "") : undefined}
                  isOpen={open.has(id)}
                  onToggle={toggle}
                  draft={drafts.get(id) ?? NO_DRAFT}
                  onDraft={setDraft}
                />
              </div>
            );
          })}
        </div>
      </div>
      {!following && (
        <button type="button" className="cc-down" onClick={() => void store.jumpToEnd()}>
          <span aria-hidden="true">↓</span> {unread > 0 ? `Down, ${unread} new` : "Down"}
        </button>
      )}
    </div>
  );
}

interface RowViewProps {
  row: Row;
  by: string | undefined;
  work: string | undefined;
  isOpen: boolean;
  /**
   * With the key of the row: that of a single tool call becomes the key of the
   * group when the next call comes, which then is as open as the call was.
   */
  onToggle: (id: string, row: string) => void;
  draft: readonly Given[];
  onDraft: (entry: string, draft: Given[]) => void;
}

/** Drawn again only when something in it has changed. */
const RowView = memo(function RowView({ row, by, work, isOpen, onToggle, draft, onDraft }: RowViewProps) {
  if (row.type === "tools") {
    return (
      <ToolGroup
        entries={row.entries}
        isOpen={isOpen}
        onToggle={() => {
          onToggle(row.key, row.key);
        }}
      />
    );
  }
  const { entry, isGrouped, goesOn } = row;
  return (
    <div className={isGrouped ? "cc-grouped" : undefined}>
      <EntryView
        entry={entry}
        by={by}
        goesOn={goesOn}
        work={work}
        isOpen={isOpen}
        onToggle={() => {
          onToggle(entry.id, row.key);
        }}
        draft={draft}
        onDraft={(changed) => {
          onDraft(entry.id, changed);
        }}
      />
    </div>
  );
});

const LABEL = {
  user: "You",
  agent: "Agent",
  thought: "Thought",
  tool: "Tool call",
  permission: "Permission",
  question: "Question",
  notice: "Notice",
};

const isFoldable = (row: Row | undefined): boolean =>
  row?.type === "tools" || row?.entry.kind === "tool" || row?.entry.kind === "thought";

function labelOf(row: Row, by: string | undefined): string {
  if (row.type === "tools") return "Tool calls";
  if (row.entry.kind !== "user") return LABEL[row.entry.kind];
  return (by ?? LABEL.user) + (row.entry.delivery === "note" ? ", note" : "");
}

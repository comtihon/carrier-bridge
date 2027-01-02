import type { Entry } from "../client";
import { Permission, Questions, type Given } from "./Asked";
import { useChat } from "./host";
import { LongText } from "./LongText";
import { Markdown } from "./Markdown";
import { ToolCall } from "./ToolCall";

export interface EntryViewProps {
  entry: Entry;
  /** The title of the work the entry is about. */
  work: string | undefined;
  isOpen: boolean;
  onToggle: () => void;
  draft: readonly Given[];
  onDraft: (draft: Given[]) => void;
  /** Who wrote or answered it, where that is worth saying. */
  by: string | undefined;
  /** The message before is by the same person. */
  goesOn: boolean;
}

const DELIVERY = { queued: "Waits for the end of this turn", sent: null, failed: "Not delivered", note: "Note, not sent to the AI" };
const LEVEL = { info: "Note", warning: "Warning", error: "Error" };

export function EntryView({ entry, work, isOpen, onToggle, draft, onDraft, by, goesOn }: EntryViewProps) {
  const { formatTime } = useChat();
  switch (entry.kind) {
    case "user":
      return (
        <div className="cc-user" data-other={by !== undefined || undefined} data-note={entry.delivery === "note" || undefined}>
          {by !== undefined && !goesOn && (
            <p className="cc-name" title={entry.author?.name}>
              <bdi>{by}</bdi>
            </p>
          )}
          <LongText entry={entry}>
            <p className="cc-plain">{entry.text}</p>
          </LongText>
          {entry.attachments.length > 0 && <p>Attached: {entry.attachments.map(({ name }) => name).join(", ")}</p>}
          <p className="cc-meta">
            <time dateTime={entry.at}>{formatTime(entry.at)}</time>
            {DELIVERY[entry.delivery] !== null && <span data-delivery={entry.delivery}> · {DELIVERY[entry.delivery]}</span>}
          </p>
        </div>
      );
    case "agent":
      return (
        <LongText entry={entry}>
          <Markdown text={entry.text} />
          {entry.is_open && <span className="cc-meta">Writing…</span>}
        </LongText>
      );
    case "thought":
      return (
        <div className="cc-thought">
          <button type="button" className="cc-fold" aria-expanded={isOpen} onClick={onToggle}>
            {entry.is_open ? "Thinking…" : "Thought"}
          </button>
          {isOpen && (
            <LongText entry={entry}>
              <Markdown text={entry.text} />
            </LongText>
          )}
        </div>
      );
    case "tool":
      return <ToolCall entry={entry} isOpen={isOpen} onToggle={onToggle} />;
    case "permission":
      return <Permission entry={entry} work={work} by={by} />;
    case "question":
      return <Questions entry={entry} work={work} by={by} draft={draft} onDraft={onDraft} />;
    case "notice":
      return (
        <div className="cc-notice" data-level={entry.level}>
          <LongText entry={entry}>
            <p className="cc-plain">
              <strong>{LEVEL[entry.level]}:</strong> {entry.text}
            </p>
          </LongText>
        </div>
      );
  }
}

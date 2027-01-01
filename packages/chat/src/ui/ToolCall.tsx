import type { Entry } from "../client";
import { LongText } from "./LongText";
import { TOOL } from "./looks";
import { Status } from "./Status";

type ToolEntry = Extract<Entry, { kind: "tool" }>;

interface Foldable {
  isOpen: boolean;
  onToggle: () => void;
}

export function ToolCall({ entry, isOpen, onToggle }: { entry: ToolEntry } & Foldable) {
  const look = TOOL[entry.status];
  return (
    <div className="cc-tool">
      <button type="button" className="cc-fold" aria-expanded={isOpen} onClick={onToggle}>
        <span className="cc-tool-title">{entry.title}</span>
        <Status look={look} status={look.status} />
      </button>
      {isOpen && (
        <div className="cc-tool-body">
          {entry.input !== "" && (
            <>
              <h4>Input</h4>
              <pre className="cc-output">{entry.input}</pre>
            </>
          )}
          {entry.diff_files.length > 0 && (
            <>
              <h4>Changed files</h4>
              <ul>
                {entry.diff_files.map((file) => (
                  <li key={file}>
                    <code>{file}</code>
                  </li>
                ))}
              </ul>
            </>
          )}
          <h4>Output</h4>
          <LongText entry={entry}>
            <pre className="cc-output">{entry.output === "" ? "(none)" : entry.output}</pre>
          </LongText>
        </div>
      )}
    </div>
  );
}

export function ToolGroup({ entries, isOpen, onToggle }: { entries: readonly ToolEntry[] } & Foldable) {
  const failed = entries.filter((entry) => entry.status === "failed").length;
  const running = entries.findLast((entry) => entry.status === "in_progress" || entry.status === "pending");
  return (
    <button type="button" className="cc-fold cc-tool" aria-expanded={isOpen} onClick={onToggle}>
      <span className="cc-tool-title">
        {entries.length} tool calls{running && `, now: ${running.title}`}
      </span>
      {failed > 0 && <Status look={{ icon: TOOL.failed.icon, word: `${failed} failed` }} status="cancelled" />}
    </button>
  );
}

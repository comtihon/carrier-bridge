import { useId } from "react";
import type { Entry } from "../client";
import { useChat } from "./host";
import { useAction } from "./use-action";

type Asked<K extends Entry["kind"]> = Extract<Entry, { kind: K }>;

export function Permission({ entry }: { entry: Asked<"permission"> }) {
  const { store } = useChat();
  const { isBusy, error, run } = useAction();
  const chosen = entry.options.find((option) => option.id === entry.answer);
  // Below its name is what the call would do, such as all lines of a script.
  const [name, ...rest] = entry.title.split("\n");
  const call = rest.join("\n");
  return (
    <div className="cc-asked" data-open={entry.answer === null || undefined}>
      <p>
        <strong>Permission:</strong> {name}
      </p>
      {call !== "" && (
        <pre className="cc-output" tabIndex={0} aria-label="What it would do">
          {call}
        </pre>
      )}
      {entry.answer !== null ? (
        <p>Answer: {chosen?.name ?? entry.answer}</p>
      ) : (
        <div className="cc-buttons" role="group" aria-label={`Answer: ${name}`}>
          {entry.options.map(({ id, name: option }) => (
            <button
              key={id}
              type="button"
              disabled={isBusy}
              onClick={() => void run(() => store.answer(entry.id, { answer: id }))}
            >
              {option}
            </button>
          ))}
        </div>
      )}
      {error !== null && <p role="alert">{error}</p>}
    </div>
  );
}

/** What is given for one question so far. Apart, because a text can begin like an option. */
export interface Given {
  option: string | null;
  text: string;
}

const NOTHING: Given = { option: null, text: "" };
const answerOf = ({ option, text }: Given): string => option ?? text.trim();

interface QuestionsProps {
  entry: Asked<"question">;
  /** Kept outside: scrolled away, the form does not exist. */
  draft: readonly Given[];
  onDraft: (draft: Given[]) => void;
}

export function Questions({ entry, draft, onDraft }: QuestionsProps) {
  const { store } = useChat();
  const { isBusy, error, run } = useAction();
  const id = useId();
  const { answers, questions } = entry;
  if (answers) {
    return (
      <dl className="cc-asked">
        {questions.map(({ question }, n) => (
          <div key={n}>
            <dt>{question}</dt>
            <dd>{answers.length === 0 ? <em>Called off without an answer</em> : answers[n]}</dd>
          </div>
        ))}
      </dl>
    );
  }
  const given = questions.map((_, n) => draft[n] ?? NOTHING);
  const give = (n: number, change: Partial<Given>) => {
    onDraft(given.with(n, { ...NOTHING, ...change }));
  };
  return (
    <form
      className="cc-asked"
      data-open
      onSubmit={(event) => {
        event.preventDefault();
        void run(() => store.answer(entry.id, { answers: given.map(answerOf) }));
      }}
    >
      {questions.map(({ question, options }, n) => (
        <fieldset key={n}>
          <legend>{question}</legend>
          {options.map((option) => (
            <label key={option} className="cc-option">
              <input
                type="radio"
                name={`${id}-${n}`}
                checked={given[n]?.option === option}
                onChange={() => {
                  give(n, { option });
                }}
              />
              {option}
            </label>
          ))}
          <input
            type="text"
            aria-label={options.length > 0 ? `Another answer: ${question}` : question}
            placeholder={options.length > 0 ? "Another answer" : "Your answer"}
            value={given[n]?.text ?? ""}
            onChange={(event) => {
              give(n, { text: event.target.value });
            }}
          />
        </fieldset>
      ))}
      <button type="submit" disabled={isBusy || given.some((answer) => answerOf(answer) === "")}>
        Answer
      </button>
      {error !== null && <p role="alert">{error}</p>}
    </form>
  );
}

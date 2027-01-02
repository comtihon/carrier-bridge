import { useId } from "react";
import type { Entry } from "../client";
import { useChat } from "./host";
import { approvalOf } from "./plan";
import { useAction } from "./use-action";

type Asked<K extends Entry["kind"]> = Extract<Entry, { kind: K }>;

export function Permission({ entry, work }: { entry: Asked<"permission">; work: string | undefined }) {
  const plan = work === undefined ? null : approvalOf(work, entry.title);
  // Below its name is what the call would do, such as all lines of a script.
  const [name = "", ...rest] = entry.title.split("\n");
  if (work !== undefined && plan !== null)
    return <Choice entry={entry} what="Approval for the work" name={`“${work}”`} text={plan} textLabel="What is to be approved" />;
  return <Choice entry={entry} what="Permission" name={name} text={rest.join("\n")} textLabel="What it would do" isCode />;
}

interface ChoiceProps {
  entry: Asked<"permission">;
  what: string;
  name: string;
  text: string;
  textLabel: string;
  isCode?: boolean;
}

function Choice({ entry, what, name, text, textLabel, isCode = false }: ChoiceProps) {
  const { store } = useChat();
  const { isBusy, error, run } = useAction();
  const chosen = entry.options.find((option) => option.id === entry.answer);
  return (
    <div className="cc-asked" data-open={entry.answer === null || undefined}>
      <p>
        <strong>{what}:</strong> {name}
      </p>
      {text !== "" && (
        <pre className={isCode ? "cc-output" : "cc-output cc-prose"} tabIndex={0} aria-label={textLabel}>
          {text}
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
  /** The title of the work that asks; otherwise the assistant does. */
  work: string | undefined;
  /** Kept outside: scrolled away, the form does not exist. */
  draft: readonly Given[];
  onDraft: (draft: Given[]) => void;
}

export function Questions({ entry, work, draft, onDraft }: QuestionsProps) {
  const { store } = useChat();
  const { isBusy, error, run } = useAction();
  const id = useId();
  const { answers, questions } = entry;
  const asker = work !== undefined && <p className="cc-meta">For the work “{work}”</p>;
  if (answers) {
    return (
      <div className="cc-asked">
        {asker}
        <dl>
          {questions.map(({ question }, n) => (
            <div key={n}>
              <dt>{question}</dt>
              <dd>{answers.length === 0 ? <em>Called off without an answer</em> : answers[n]}</dd>
            </div>
          ))}
        </dl>
      </div>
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
      {asker}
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

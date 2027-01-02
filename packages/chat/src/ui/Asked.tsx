import { useId, useState } from "react";
import { ApiError, type Answer, type Entry } from "../client";
import { useChat } from "./host";
import { approvalOf } from "./plan";
import { useAction } from "./use-action";

type Asked<K extends Entry["kind"]> = Extract<Entry, { kind: K }>;

/** One answer counts. Somebody else may have been first, and that is no failure. */
function useAnswer(entry: string) {
  const { store } = useChat();
  const { run, ...action } = useAction();
  const [tooLate, setTooLate] = useState<string | null>(null);
  const answer = (given: Answer) =>
    run(async () => {
      setTooLate(null);
      try {
        await store.answer(entry, given);
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 409) throw error;
        setTooLate(error.message);
      }
    });
  return { ...action, answer, tooLate };
}

function TooLate({ reason }: { reason: string | null }) {
  return (
    reason !== null && (
      <p role="status" className="cc-meta">
        Your answer was not used: {reason}
      </p>
    )
  );
}

function AnsweredBy({ by }: { by: string | undefined }) {
  return (
    by !== undefined && (
      <p className="cc-meta">
        Answered by <bdi>{by}</bdi>
      </p>
    )
  );
}

/** Instead of a way to answer, for who may not. */
function NotYours() {
  const { cannotAct } = useChat();
  return cannotAct !== null && <p className="cc-meta">You cannot answer this. {cannotAct}</p>;
}

interface PermissionProps {
  entry: Asked<"permission">;
  work: string | undefined;
  /** Who has answered. */
  by: string | undefined;
}

export function Permission({ entry, work, by }: PermissionProps) {
  const plan = work === undefined ? null : approvalOf(work, entry.title);
  // Below its name is what the call would do, such as all lines of a script.
  const [name = "", ...rest] = entry.title.split("\n");
  if (work !== undefined && plan !== null)
    return <Choice entry={entry} by={by} what="Approval for the work" name={`“${work}”`} text={plan} textLabel="What is to be approved" />;
  return <Choice entry={entry} by={by} what="Permission" name={name} text={rest.join("\n")} textLabel="What it would do" isCode />;
}

interface ChoiceProps extends Omit<PermissionProps, "work"> {
  what: string;
  name: string;
  text: string;
  textLabel: string;
  isCode?: boolean;
}

function Choice({ entry, by, what, name, text, textLabel, isCode = false }: ChoiceProps) {
  const { cannotAct } = useChat();
  const { isBusy, error, answer, tooLate } = useAnswer(entry.id);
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
        <>
          <p>Answer: {chosen?.name ?? entry.answer}</p>
          <AnsweredBy by={by} />
        </>
      ) : (
        <div className="cc-buttons" role="group" aria-label={`Answer: ${name}`}>
          {entry.options.map(({ id, name: option }) => (
            <button
              key={id}
              type="button"
              disabled={isBusy || cannotAct !== null}
              onClick={() => void answer({ answer: id })}
            >
              {option}
            </button>
          ))}
        </div>
      )}
      {entry.answer === null && <NotYours />}
      <TooLate reason={tooLate} />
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
  /** Who has answered. */
  by: string | undefined;
  entry: Asked<"question">;
  /** The title of the work that asks; otherwise the assistant does. */
  work: string | undefined;
  /** Kept outside: scrolled away, the form does not exist. */
  draft: readonly Given[];
  onDraft: (draft: Given[]) => void;
}

export function Questions({ entry, work, by, draft, onDraft }: QuestionsProps) {
  const { cannotAct } = useChat();
  const { isBusy, error, answer, tooLate } = useAnswer(entry.id);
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
        <AnsweredBy by={by} />
        <TooLate reason={tooLate} />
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
        void answer({ answers: given.map(answerOf) });
      }}
    >
      {asker}
      {questions.map(({ question, options }, n) => (
        <fieldset key={n} disabled={cannotAct !== null}>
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
      <button type="submit" disabled={isBusy || cannotAct !== null || given.some((answer) => answerOf(answer) === "")}>
        Answer
      </button>
      <NotYours />
      <TooLate reason={tooLate} />
      {error !== null && <p role="alert">{error}</p>}
    </form>
  );
}

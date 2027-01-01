import type { Entry } from "./types";

/** The one text of an entry that can grow and be too long for it. */
export function textOf(entry: Entry): string | null {
  switch (entry.kind) {
    case "user":
    case "agent":
    case "thought":
    case "notice":
      return entry.text;
    case "tool":
      return entry.output;
    case "permission":
    case "question":
      return null;
  }
}

export function withText(entry: Entry, text: string): Entry {
  switch (entry.kind) {
    case "user":
    case "agent":
    case "thought":
    case "notice":
      return { ...entry, text };
    case "tool":
      return { ...entry, output: text };
    case "permission":
    case "question":
      return entry;
  }
}

/** Whether a person has to answer it. */
export function isUnanswered(entry: Entry): boolean {
  return (entry.kind === "permission" && entry.answer === null) || (entry.kind === "question" && entry.answers === null);
}

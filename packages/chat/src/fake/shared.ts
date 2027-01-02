import type { Entry } from "../client";
import { ASSISTANT, makeEntry, makePlan, type Content } from "./build";
import type { FakePerson } from "./people";
import type { Recording } from "./server";

const TOOLS = { id: "team-tools", name: "Tools" };
const DOCS = { id: "team-docs", name: "Docs" };

export const MIRA: FakePerson = { id: "mira", name: "Mira Sand", teams: [TOOLS, DOCS] };
export const JONAS: FakePerson = { id: "jonas", name: "Jonas Feld", teams: [TOOLS] };
/** Reads and writes notes, and may not talk to the AI. */
export const NOOR: FakePerson = {
  id: "noor",
  name: "Noor Amari",
  teams: [TOOLS],
  act_reason: "Your role has no access to the assistant.",
};
export const PEOPLE = [MIRA, JONAS, NOOR];

const wrote = ({ id, name }: FakePerson, text: string, delivery: "sent" | "note" = "sent"): Content => ({
  kind: "user",
  text,
  attachments: [],
  delivery,
  author: { id, name },
});

/** A chat of Mira's that her team can see too, in which more than one has written. */
export function sharedSession(): Recording {
  const contents: Content[] = [
    wrote(MIRA, "Why did the nightly import fail?"),
    {
      kind: "tool",
      title: "Read the log of run 481",
      tool_kind: "read",
      status: "completed",
      input: "run 481",
      output: "row 4812: amount is empty",
      diff_files: [],
    },
    { kind: "agent", text: "Row **4812** has no amount, and the import stops at the first bad row.", is_open: false },
    wrote(JONAS, "Could it skip such rows and report them at the end?"),
    wrote(JONAS, "We had the same in October."),
    {
      kind: "permission",
      title: "Change the workflow “Nightly import”",
      options: [
        { id: "once", name: "Allow once", kind: "allow_once" },
        { id: "no", name: "Reject", kind: "reject_once" },
      ],
      answer: "once",
      answered_by: { id: MIRA.id, name: MIRA.name },
    },
    { kind: "agent", text: "Done: bad rows are left out, and the last step lists them.", is_open: false },
    wrote(NOOR, "I will ask accounting where the amount went.", "note"),
    wrote(MIRA, "Thanks! Not worth a question to the AI.", "note"),
  ];
  const entries: Entry[] = contents.map((content, n) => makeEntry(n + 1, content));
  const owner = { id: MIRA.id, name: MIRA.name };
  return {
    plan: makePlan("", []),
    entries,
    steps: [],
    session: { ...ASSISTANT, title: "Nightly import", visibility: "team", team_id: TOOLS.id, owner },
  };
}

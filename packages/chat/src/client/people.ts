import type { Entry, Person, Rights, SessionView } from "./types";

const ALL: Rights = { act: true, note: true, manage: true };

/** What the caller may do; everything when an older carrier does not say. */
export const rightsOf = ({ can }: Pick<SessionView, "can">): Rights => can ?? ALL;

/** Others can see it too. */
export const isShared = ({ visibility = "private" }: Pick<SessionView, "visibility">): boolean => visibility !== "private";

/** Who wrote it, or answered it. Before entries had authors it was the owner. */
export function personOf(entry: Entry, owner: Person | null | undefined): Person | null {
  if (entry.kind === "user") return entry.author ?? owner ?? null;
  const isAnswered =
    (entry.kind === "permission" && entry.answer !== null) ||
    // Without answers it was called off, by nobody.
    (entry.kind === "question" && !!entry.answers?.length);
  if (!isAnswered) return null;
  // An older carrier has a mere id there.
  return (typeof entry.answered_by === "string" ? null : entry.answered_by) ?? owner ?? null;
}

const LONGEST = 40;

/** A name for where there is little room. */
export function shortName({ id, name }: Person): string {
  const letters = Array.from(name.trim() || id);
  return letters.length > LONGEST ? `${letters.slice(0, LONGEST - 1).join("")}…` : letters.join("");
}

/** What to call these people: two with the same one get a part of their ids. */
export function namesFor(people: Iterable<Person>): (person: Person) => string {
  const ids = new Map<string, Set<string>>();
  for (const person of people) ids.set(shortName(person), new Set([...(ids.get(shortName(person)) ?? []), person.id]));
  return (person) => {
    const name = shortName(person);
    const same = [...(ids.get(name) ?? [])].filter((id) => id !== person.id);
    if (same.length === 0) return name;
    const end = person.id.slice(-4);
    return `${name} (${same.some((id) => id.endsWith(end)) ? person.id : end})`;
  };
}

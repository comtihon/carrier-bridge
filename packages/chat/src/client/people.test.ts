import { expect, test } from "vitest";
import { makeEntry } from "../fake";
import { namesFor, personOf, rightsOf } from ".";

const person = (id: string, name: string) => ({ id, name });

test("two people with one name are told apart, and a long name is cut", () => {
  const people = [person("u-1111", "Kim Lund"), person("u-2222", "Kim Lund "), person("u-3333", "Ada Berg"), person("u-4444", "x".repeat(500))];
  const nameOf = namesFor([...people, person("u-3333", "Ada Berg")]);
  expect(people.map(nameOf)).toEqual(["Kim Lund (1111)", "Kim Lund (2222)", "Ada Berg", `${"x".repeat(39)}…`]);
});

test("ids with the same end are shown whole, and who has no name is called by the id", () => {
  const people = [person("a-1111", "Kim"), person("b-1111", "Kim"), person("u-5", "  ")];
  expect(people.map(namesFor(people))).toEqual(["Kim (a-1111)", "Kim (b-1111)", "u-5"]);
});

test("what has no author is the owner's, and a question that was called off is nobody's", () => {
  const owner = person("mira", "Mira Sand");
  const old = makeEntry(1, { kind: "user", text: "hi", attachments: [], delivery: "sent" });
  const permission = { kind: "permission", title: "x", options: [] } as const;
  expect(personOf(old, owner)).toBe(owner);
  expect(personOf(old, undefined)).toBeNull();
  expect(personOf(makeEntry(1, { ...permission, options: [], answer: "yes", answered_by: "some-id" }), owner)).toBe(owner);
  expect(personOf(makeEntry(1, { ...permission, options: [], answer: null, answered_by: null }), owner)).toBeNull();
  expect(personOf(makeEntry(1, { kind: "question", questions: [], answers: [] }), owner)).toBeNull();
});

test("an older carrier does not say what the caller may do, which is everything", () => {
  expect(rightsOf({})).toEqual({ act: true, note: true, manage: true });
});

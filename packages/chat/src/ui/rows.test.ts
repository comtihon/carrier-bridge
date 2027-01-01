import { expect, test } from "vitest";
import { makeEntry, type Content } from "../fake";
import { RowBuilder, rowOf } from "./rows";

const tool: Content = {
  kind: "tool",
  title: "t",
  tool_kind: "read",
  status: "completed",
  input: "",
  output: "",
  diff_files: [],
};
const note: Content = { kind: "notice", level: "info", text: "n" };
const entries = [note, tool, tool, tool, tool, note].map((content, n) => makeEntry(n + 1, content));
const closed = new Set<string>();

test("a group keeps its key while the window moves over it in both directions", () => {
  const builder = new RowBuilder();
  const key = builder.build(entries.slice(3, 4), closed)[0]?.key;
  expect(key).toBeDefined();
  for (const [from, to] of [[2, 5], [0, 6], [4, 6], [0, 5]])
    expect(builder.build(entries.slice(from, to), closed).map((row) => row.key)).toContain(key);
});

test("rows that did not change stay the same objects", () => {
  const builder = new RowBuilder();
  const before = builder.build(entries, closed);
  const after = builder.build([...entries.slice(0, 5), makeEntry(6, { ...note, text: "other" })], closed);
  expect(after.map((row, n) => row === before[n])).toEqual([true, true, false]);
});

test("a position is found in a folded and in an open group", () => {
  const builder = new RowBuilder();
  const rows = builder.build(entries, closed);
  expect(rowOf(rows, 4)).toBe(1);
  expect(rowOf(builder.build(entries, new Set([rows[1]?.key ?? ""])), 4)).toBe(4);
  expect(rowOf(rows, 7)).toBe(-1);
});

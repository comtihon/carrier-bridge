import { expect, it } from "vitest";
import { itemFromHash, itemHash } from "./itemAddress";

it("names what is open, and reads it back", () => {
  for (const item of [{ kind: "session", id: "one" }, { kind: "workflow-runs", id: "repo.daily-check_2" }] as const) {
    expect(itemFromHash(itemHash(item))).toEqual(item);
  }
});

it("ignores other links and broken ids", () => {
  for (const hash of ["", "#run=a", "#workflow-runs=", "#workflow-runs=a/b", "#workflow-runs=.", "#workflow-runs=..", "#workflow-runs=%3Cb%3E", "#workflow=a"]) {
    expect(itemFromHash(hash)).toBeNull();
  }
});

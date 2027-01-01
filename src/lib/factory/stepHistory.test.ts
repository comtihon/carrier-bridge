import { expect, it } from "vitest";
import { makeRun } from "@/test/factoryFixtures";
import { matchesRun, passedAs } from "./stepHistory";

it("a run passed a step when the step ended, one way or another", () => {
  const run = makeRun("r", { a: "finished", b: "failed", c: "skipped", d: "running", e: "pending", f: undefined, g: "waiting_approval" });
  expect(["a", "b", "c", "d", "e", "f", "g", "missing"].map((id) => passedAs(run, id)))
    .toEqual(["finished", "failed", "skipped", null, null, null, null, null]);
});

it("finds a run by date, name, id and input, with every word", () => {
  const run = makeRun("abc-123", {}, {
    workflow_name: "Nightly review", user_request: "Fix the login page", created_at: new Date(2027, 0, 5, 14, 30).toISOString(),
  });
  for (const search of ["2027-01-05", "5 jan", "Jan 5", "14:30", "nightly", "abc-1", "LOGIN", "login 2027-01", ""]) {
    expect(matchesRun(run, search), search).toBe(true);
  }
  for (const search of ["2027-01-06", "logout", "login 2026"]) expect(matchesRun(run, search), search).toBe(false);
});

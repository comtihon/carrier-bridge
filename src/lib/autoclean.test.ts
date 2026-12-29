import { describe, expect, it } from "vitest";
import { autocleanProblems, deletesAnything, runRuleText } from "./autoclean";
import type { AutocleanSettings, RunCleanRule } from "./autocleanApi";

const OFF: RunCleanRule = { enabled: false, combine: "and", keep_latest: null, successful: false, failed: false, older_than: null };
const settings = (runs: Partial<RunCleanRule> = {}, over: Partial<AutocleanSettings> = {}): AutocleanSettings => ({
  scripts: { mode: "disabled", days: 90 }, agents: { mode: "disabled", days: 90 }, runs: { ...OFF, ...runs }, ...over,
});

describe("autoclean rules", () => {
  it("know whether they delete anything", () => {
    expect(deletesAnything(settings({ failed: true }))).toBe(false);
    expect(deletesAnything(settings({ enabled: true, failed: true }))).toBe(true);
    expect(deletesAnything(settings({}, { agents: { mode: "unreferenced", days: 90 } }))).toBe(true);
  });

  it("refuse what the server refuses", () => {
    expect(autocleanProblems(settings())).toEqual([]);
    expect(autocleanProblems(settings({ enabled: true }))).toHaveLength(1);
    expect(autocleanProblems(settings({ successful: true, failed: true }))).toHaveLength(1);
    expect(autocleanProblems(settings({ successful: true, failed: true, combine: "or" }))).toEqual([]);
    expect(autocleanProblems(settings({ keep_latest: 0 }))).toHaveLength(1);
    expect(autocleanProblems(settings({ older_than: { value: NaN, unit: "days" } }))).toHaveLength(1);
    expect(autocleanProblems(settings({}, { scripts: { mode: "unused", days: 0 } }))).toHaveLength(1);
  });

  it("read as a sentence", () => {
    expect(runRuleText(settings({ failed: true, older_than: { value: 30, unit: "days" } }).runs))
      .toBe("A run is deleted when it failed AND ended more than 30 days ago.");
    expect(runRuleText(settings({ combine: "or", keep_latest: 20, successful: true }).runs))
      .toBe("A run is deleted when it is not among the latest 20 of its workflow OR succeeded. The latest 20 of each workflow always stay.");
  });
});

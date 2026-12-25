import { describe, expect, it } from "vitest";
import {
  changedOptions, dailySchedule, dailyTime, formOf, goneTargets, needsTargets, optionsBySetup, refusedOption,
} from "./setupOptions";
import type { IntegrationSetup, SetupOption } from "./types";

function option(key: string, type: string, value: unknown, changes: Partial<SetupOption> = {}): SetupOption {
  return { key, name: key, type, default: value, value, ...changes };
}

function setup(key: string, options?: SetupOption[]): IntegrationSetup {
  return { key, name: key, description: "", includes: [], installed: false, workflows: [], agents: [], needs: [], options };
}

describe("schedule", () => {
  it("is a time of the day only when it is once a day", () => {
    expect(dailyTime("5 2 * * *")).toBe("02:05");
    expect(dailyTime(" 00 14 * * * ")).toBe("14:00");
    for (const other of ["0 2 * * 1", "*/5 2 * * *", "0 2,3 * * *", "60 2 * * *", "0 24 * * *", "@daily", ""]) {
      expect(dailyTime(other)).toBeNull();
    }
    expect(dailySchedule("02:05")).toBe("5 2 * * *");
    expect(dailySchedule("")).toBe("");
  });
});

describe("changed options", () => {
  it("leaves out what is as it stands, whatever the order and the spaces", () => {
    const options = [
      option("text", "text", null), option("zone", "time_zone", "UTC"), option("list", "targets", ["a/b", "c/d"]),
      option("settings", "target_settings", { "a/b": { target: "x", follow: "release" }, "c/d": { target: "y" } }),
    ];
    expect(changedOptions(options, {
      text: "  ", zone: " UTC ", list: ["c/d", "a/b"],
      settings: { "c/d": { target: "y", upstream: "" }, "a/b": { follow: "release", target: " x " }, "e/f": {} },
    })).toEqual({});
  });

  it("sends whole values without what is empty, and nothing of other setups", () => {
    const options = [option("list", "targets", ["a/b"]), option("settings", "target_settings", {}), option("zone", "time_zone", "UTC")];
    expect(changedOptions(options, {
      list: [], settings: { "a/b": { target: " staging ", follow: null } }, zone: "", other: "x",
    })).toEqual({ list: [], settings: { "a/b": { target: "staging" } }, zone: "" });
  });
});

describe("options", () => {
  it("are shown once, with the first setup that has them", () => {
    const ci = option("ci", "text", null);
    const setups = [setup("a", [ci]), setup("b", [option("when", "schedule", ""), ci]), setup("c")];
    const keys = (wanted: string[]) => [...optionsBySetup(setups, wanted)].map(([key, own]) => [key, own.map((o) => o.key)]);
    expect(keys(["a", "b", "c"])).toEqual([["a", ["ci"]], ["b", ["when"]], ["c", []]]);
    expect(keys(["b"])).toEqual([["b", ["when", "ci"]]]);
  });

  it("have a form only for values and types that are known", () => {
    expect(formOf(option("x", "colour", "red"), "red").kind).toBe("unknown_type");
    for (const [type, value] of [["schedule", 5], ["targets", "a/b"], ["targets", [1]], ["target_settings", ["a"]], ["target_settings", { a: "b" }]] as const) {
      expect(formOf(option("x", type, value), value).kind).toBe("unknown_value");
    }
    expect(formOf(option("x", "targets", null), null)).toEqual({ kind: "targets", value: [] });
  });

  it("tell whether repositories have to be selected", () => {
    expect(needsTargets(setup("a", [option("list", "targets", [])]))).toBe(false);
    expect(needsTargets(setup("a", [option("ci", "text", null)]))).toBe(true);
    expect(needsTargets(setup("a"))).toBe(true);
  });

  it("know which one a refusal is about", () => {
    const options = [option("schedule", "schedule", "")];
    expect(refusedOption("option 'schedule': five fields: a b", options)).toEqual({ key: "schedule", why: "five fields: a b" });
    expect(refusedOption("option 'other': no", options)).toBeNull();
    expect(refusedOption("not possible yet", options)).toBeNull();
    expect(refusedOption(null, options)).toBeNull();
  });

  it("find lost targets in any spelling", () => {
    expect(goneTargets(["ACME/api", "acme/old"], ["acme/api"])).toEqual(["acme/old"]);
  });
});

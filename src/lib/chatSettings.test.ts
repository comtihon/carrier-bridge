import { describe, expect, it } from "vitest";
import type { ChatSettings, UsageStanding } from "./chatApi";
import { engineProblem, settingsToSave, unknownTools, withGroup } from "./chatSettings";
import { standingParts, withStandings } from "./chatUsage";

const llm = { kind: "llm", provider: null, model: null } as const;
const none = { period: "day", tokens: null, cost_usd: null, messages: null } as const;

describe("settingsToSave", () => {
  it("leaves out entries that set nothing, but keeps an empty list of tools", () => {
    const value: ChatSettings = {
      engine: llm,
      teams: [
        { team_id: "empty", engine: null, tools: null, caps: none },
        { team_id: "mute", engine: null, tools: [], caps: none },
      ],
      users: [{ user_id: "u", tools: null, caps: { ...none, messages: 0 } }],
      prices: [{ model: " m ", input: 1, cached_input: null, output: 2 }, { model: " ", input: 0, cached_input: null, output: 0 }],
    };
    expect(settingsToSave(value)).toEqual({
      engine: llm,
      teams: [{ team_id: "mute", engine: null, tools: [], caps: null }],
      users: value.users,
      prices: [{ model: "m", input: 1, cached_input: null, output: 2 }],
    });
  });

  it("wants an agent, and a machine or a pool", () => {
    expect(engineProblem(llm)).toBeNull();
    expect(engineProblem({ kind: "agent", agent_id: "" })).toMatch(/agent/);
    expect(engineProblem({ kind: "runtime", runner_id: "", acp_agent: null, model: null })).toMatch(/machine/);
    expect(engineProblem({ kind: "runtime", pool_id: "p", acp_agent: null, model: null })).toBeNull();
  });
});

describe("tools", () => {
  const group = { id: "workflows", tools: [{ name: "list_workflows" }, { name: "run_workflow" }] };
  it("a whole group replaces its single tools", () => {
    expect(withGroup(["other", "run_workflow"], group, true)).toEqual(["other", "workflows"]);
    expect(withGroup(["other", "workflows"], group, false)).toEqual(["other"]);
    expect(unknownTools(["other", "workflows", "run_workflow"], [group])).toEqual(["other"]);
  });
});

describe("usage", () => {
  const standing = (over: Partial<UsageStanding> = {}): UsageStanding => ({
    scope: "user", id: "u", period: "day", resets_at: "2030-01-01T00:00:00Z", part: 0.82, state: "warning",
    caps: { ...none, messages: 50 }, used: { messages: 41, tokens: 1234, cost_usd: 1.5 }, ...over,
  });
  it("names only what is capped, or everything without caps", () => {
    expect(standingParts(standing())).toEqual(["41 of 50 messages"]);
    expect(standingParts(standing({ caps: null }))).toEqual(["41 messages", "1,234 tokens", "about $1.50"]);
  });
  it("an event replaces what was known of the same cap", () => {
    const team = standing({ scope: "team", id: "t" });
    const next = withStandings({ blocked: false, usage: [standing(), team] }, [standing({ state: "blocked" })]);
    expect(next.blocked).toBe(true);
    expect(next.usage.map((s) => [s.scope, s.state])).toEqual([["team", "warning"], ["user", "blocked"]]);
  });
});

import { describe, it, expect } from "vitest";
import {
  appNameProblem, defaultGitHubAppName, fromLimitsDraft, installationsText, limitsProblem, limitText, newLimit, permissionsText,
  toLimitsDraft,
} from "./githubApps";

describe("appNameProblem", () => {
  it("accepts what the backend accepts", () => {
    for (const name of ["workflows", "a", "ci-files2", "a".repeat(32)]) expect(appNameProblem(name, [])).toBeNull();
    for (const name of ["", "Workflows", "2nd", "a_b", "ci-", "a".repeat(33)]) expect(appNameProblem(name, [])).toMatch(/lower case/);
    expect(appNameProblem("main", [])).toMatch(/configured above/);
    expect(appNameProblem("workflows", ["workflows"])).toMatch(/already/);
  });
});

describe("texts", () => {
  it("names a new App after the main one, within GitHub's limit", () => {
    expect(defaultGitHubAppName("acme-carrier", "workflows")).toBe("acme-carrier-workflows");
    expect(defaultGitHubAppName("", "workflows")).toBe("carrier-workflows");
    const long = defaultGitHubAppName("a-very-long-organization-carrier", "workflows");
    expect(long.length).toBeLessThanOrEqual(34);
    expect(long).toMatch(/^[a-z].*-workflows$/);
  });

  it("writes out permissions and installations", () => {
    expect(permissionsText({ contents: "write", metadata: "read" })).toBe("contents: write, metadata: read");
    expect(installationsText([
      { account: "acme", repository_selection: "selected", suspended: false },
      { account: "beta", repository_selection: "all", suspended: true },
    ])).toBe("acme (selected repositories), beta (all repositories, suspended)");
  });
});

describe("limits", () => {
  const entry = { workflows: [], repos: ["acme/terraform", "acme/infrastructure"], branches: ["main"] };

  it("survive being typed", () => {
    const limits = { allow: [{ workflows: ["review", "github-*"], repos: [], branches: [] }], deny: [entry] };
    expect(fromLimitsDraft(toLimitsDraft(limits))).toEqual(limits);
    expect(toLimitsDraft(null)).toEqual({ allow: [], deny: [] });
    const typed = { ...newLimit(), repos: " acme/api ,, acme/* " };
    expect(fromLimitsDraft({ allow: [], deny: [typed] }).deny).toEqual([{ workflows: [], repos: ["acme/api", "acme/*"], branches: [] }]);
  });

  it("names what the backend would refuse", () => {
    const none = { workflows: [], repos: [], branches: [] };
    expect(limitsProblem({ allow: [], deny: [entry] })).toBeNull();
    expect(limitsProblem({ allow: [none], deny: [entry] })).toMatch(/Allow entry 1 is empty/);
    expect(limitsProblem({ allow: [], deny: [entry, { ...none, repos: ["terraform"] }] })).toMatch(/Deny entry 2: “terraform”/);
    expect(limitsProblem({ allow: [], deny: [{ ...none, branches: ["refs/heads/main"] }] })).toMatch(/without refs/);
  });

  it("are written out", () => {
    expect(limitText(entry)).toBe("acme/terraform, acme/infrastructure; branch main");
    expect(limitText({ ...entry, workflows: ["review"], repos: [] })).toBe("branch main; workflow review");
  });
});

import { describe, it, expect } from "vitest";
import { appNameProblem, defaultGitHubAppName, installationsText, permissionsText } from "./githubApps";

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

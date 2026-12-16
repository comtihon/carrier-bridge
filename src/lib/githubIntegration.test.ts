import { describe, it, expect } from "vitest";
import {
  defaultAppName, groupsText, newRule, parseGitHubSetupHash, parseGroups, parseList, policyProblem, ruleSummary,
} from "./githubIntegration";
import type { GitHubPolicy } from "./types";

const policy = (over: Partial<GitHubPolicy> = {}): GitHubPolicy => ({
  rules: [],
  auto_merge: { base_branches: ["staging"], authors: ["dependabot[bot]"], update_types: ["patch", "minor"], merge_method: "squash" },
  dependabot_groups: {},
  ...over,
});

describe("github setup deep link", () => {
  it("accepts only the statuses the backend sends", () => {
    expect(parseGitHubSetupHash("#github-setup-installed")).toBe("installed");
    expect(parseGitHubSetupHash("#github-setup-error")).toBe("error");
    expect(parseGitHubSetupHash("#github-setup-evil")).toBeNull();
    expect(parseGitHubSetupHash("#approve-runner")).toBeNull();
    expect(parseGitHubSetupHash("#github-app-created")).toBe("app_created");
    expect(parseGitHubSetupHash("#github-app-error")).toBe("app_error");
    expect(parseGitHubSetupHash("#github-app-installed")).toBeNull();
  });
});

describe("default App name", () => {
  it("matches the backend's carrier (<host>), cut to 34 characters", () => {
    expect(defaultAppName("https://carrier.example.com/api/v1/integrations/github/events")).toBe("carrier (carrier.example.com)");
    const long = defaultAppName("https://a-very-long-carrier-hostname.example.com/x");
    expect(long.length).toBeLessThanOrEqual(34);
    expect(long.startsWith("carrier (a-very-long")).toBe(true);
    expect(defaultAppName("not a url")).toBe("carrier (self-hosted)");
  });
});

describe("rule text fields", () => {
  it("round-trips lists and groups", () => {
    expect(parseList(" staging, ,release/* ")).toEqual(["staging", "release/*"]);
    const groups = parseGroups("minor-and-patch=minor\n\nbroken\npatches = patch");
    expect(groups).toEqual({ "minor-and-patch": "minor", patches: "patch" });
    expect(parseGroups(groupsText(groups))).toEqual(groups);
  });

  it("names new rules uniquely and summarises them", () => {
    const first = newRule([]);
    expect(newRule([first]).name).not.toBe(first.name);
    expect(ruleSummary({ ...first, action: "auto_merge", conclusions: ["success"], branches: ["staging"] }))
      .toBe("check_run success on staging → auto-merge");
  });
});

describe("policyProblem", () => {
  it("refuses what the backend refuses", () => {
    expect(policyProblem(policy())).toBeNull();
    expect(policyProblem(policy({ auto_merge: { ...policy().auto_merge, base_branches: ["Main"] } }))).toMatch(/never allowed/);
    expect(policyProblem(policy({ auto_merge: { ...policy().auto_merge, update_types: ["major"] } }))).toMatch(/patch and minor/);
    const rule = newRule([]);
    expect(policyProblem(policy({ rules: [rule] }))).toMatch(/starts a workflow/);
    expect(policyProblem(policy({ rules: [{ ...rule, workflow_id: "fix" }, { ...rule, workflow_id: "fix" }] }))).toMatch(/unique/);
  });
});

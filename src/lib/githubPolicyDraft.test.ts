import { describe, it, expect } from "vitest";
import { newRule } from "./githubIntegration";
import { addedRule, fromDraft, rebaseDraft, ruleOf, toDraft, type PolicyDraft } from "./githubPolicyDraft";
import type { GitHubPolicyView, GitHubRule } from "./types";

const rule = (name: string, changes: Partial<GitHubRule> = {}): GitHubRule => ({ ...newRule([]), name, workflow_id: "w", ...changes });

function policy(...rules: GitHubRule[]): GitHubPolicyView {
  return {
    rules, auto_merge: { base_branches: ["staging"], authors: [], update_types: ["patch"], merge_method: "squash" },
    dependabot_groups: {}, editable: true, updated_by: null, updated_at: null,
  };
}

const [A, B, C] = [rule("a"), rule("b"), rule("c")];
const names = (draft: PolicyDraft) => draft.rules.map((r) => r.name);

/** `edit` applied to a draft of `before`, on top of `after`. */
function rebased(before: GitHubPolicyView, after: GitHubPolicyView, edit: (draft: PolicyDraft) => void) {
  const mine = toDraft(before);
  edit(mine);
  return rebaseDraft(toDraft(before), mine, toDraft(after));
}

describe("fromDraft", () => {
  it("returns what was loaded, with fields this UI does not know", () => {
    const later = { ...policy({ ...A, later: [1] } as GitHubRule), revision: "r", later: { x: 1 } };
    const { editable: _e, updated_by: _b, updated_at: _a, ...stored } = later;
    expect(fromDraft(toDraft(later), later)).toEqual(stored);
  });
});

describe("ruleOf", () => {
  it("leaves out the labels a restart ignores only while there is none", () => {
    const [draft] = toDraft(policy({ ...A, restart_on_conflict: true, restart_ignores_labels: ["done"] })).rules;
    expect(ruleOf({ ...draft, restart_on_conflict: false })).not.toHaveProperty("restart_ignores_labels");
    expect(ruleOf(draft).restart_ignores_labels).toEqual(["done"]);
  });
});

describe("rebaseDraft", () => {
  it("merges the public repositories", () => {
    const after = { ...policy(A), research_in_public_repos: ["acme/web"] };
    expect(rebased(policy(A), after, () => {}).draft.research).toBe("acme/web");
    expect(rebased(policy(A), after, (d) => { d.research = "acme/api"; })).toMatchObject({ draft: { research: "acme/api" }, clashes: ["public repositories"] });
  });

  it("merges the lookup repositories", () => {
    const after = { ...policy(A), research_repositories: ["acme/infra"] };
    expect(rebased(policy(A), after, () => {}).draft.lookup).toBe("acme/infra");
    expect(rebased(policy(A), after, (d) => { d.lookup = "acme/ops"; })).toMatchObject({ draft: { lookup: "acme/ops" }, clashes: ["lookup repositories"] });
  });

  it("keeps edits of the same rule that do not touch each other", () => {
    const { draft, clashes } = rebased(policy(A), policy({ ...A, repos: ["acme/api"] }), (d) => { d.rules[0].lists.branches = "main, "; });
    expect(draft.rules[0].lists).toMatchObject({ repos: "acme/api", branches: "main, " });
    expect(clashes).toEqual([]);
  });

  it("keeps mine where both changed the same, and says so", () => {
    const after = { ...policy({ ...A, workflow_id: "theirs" }), dependabot_groups: { all: "minor" } };
    const { draft, clashes } = rebased(policy(A), after, (d) => { d.rules[0].workflow_id = "mine"; d.groups = "all"; });
    expect(draft.rules[0].workflow_id).toBe("mine");
    expect(draft.groups).toBe("all");
    expect(clashes).toEqual(['rule "a"', "Dependabot groups"]);
  });

  it("puts added rules of both where they were added", () => {
    const { draft } = rebased(policy(A, B), policy(A, B, C), (d) => { d.rules.splice(1, 0, addedRule(rule("mine"))); });
    expect(names(draft)).toEqual(["a", "mine", "b", "c"]);
  });

  it("keeps my order when I moved rules", () => {
    const { draft } = rebased(policy(A, B), policy(A, C, B), (d) => { d.rules.reverse(); });
    expect(names(draft)).toEqual(["b", "a", "c"]);
  });

  it("follows deletions, but loses no edited rule", () => {
    expect(names(rebased(policy(A, B), policy(A), () => {}).draft)).toEqual(["a"]);
    const edited = rebased(policy(A, B), policy(A), (d) => { d.rules[1].workflow_id = "mine"; });
    expect(names(edited.draft)).toEqual(["a", "b"]);
    expect(edited.clashes).toEqual(['rule "b"']);
    const deleted = rebased(policy(A, B), policy(A, { ...B, enabled: false }), (d) => { d.rules.pop(); });
    expect(names(deleted.draft)).toEqual(["a"]);
    expect(deleted.clashes).toEqual(['rule "b", which you deleted']);
  });

  it("knows a renamed rule of a setup by its origin", () => {
    const own = { ...A, origin: "setup:github:review" };
    const { draft } = rebased(policy(own), policy({ ...own, name: "renamed" }), (d) => { d.rules[0].workflow_id = "mine"; });
    expect(draft.rules).toMatchObject([{ name: "renamed", workflow_id: "mine" }]);
  });

  it("loses no rule when two have the same origin", () => {
    const twice = policy({ ...A, origin: "o" }, { ...B, origin: "o" });
    expect(names(rebased(twice, twice, () => {}).draft)).toEqual(["a", "b"]);
  });
});

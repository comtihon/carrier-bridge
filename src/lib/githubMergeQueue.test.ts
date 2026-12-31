import { describe, it, expect } from "vitest";
import { newRule } from "./githubIntegration";
import { queueDraft, queueOf, queueProblem } from "./githubMergeQueue";
import { fromDraft, rebaseDraft, toDraft } from "./githubPolicyDraft";
import type { GitHubMergeQueue, GitHubPolicyView } from "./types";

const queue: GitHubMergeQueue = {
  mode: "dry_run",
  repositories: [{ repository: "acme/api", base: "staging", required_checks: ["api-ci (acme-builds)"], later: 1 }],
  approval_for: ["postgres"],
};
const view = (merge_queue?: GitHubMergeQueue): GitHubPolicyView => ({
  rules: [{ ...newRule([]), workflow_id: "w" }],
  auto_merge: { base_branches: [], authors: [], update_types: [], merge_method: "squash" },
  dependabot_groups: {}, editable: true, updated_by: null, updated_at: null, ...(merge_queue ? { merge_queue } : {}),
});

describe("the merge queue", () => {
  it("goes back as it came, also what this UI does not know", () => {
    expect(fromDraft(toDraft(view(queue)), view(queue)).merge_queue).toEqual(queue);
    expect(fromDraft(toDraft(view()), view())).not.toHaveProperty("merge_queue");
  });

  it("changes the mode and keeps the rest", () => {
    expect(queueOf({ ...queueDraft(queue), mode: "off" }, queue)).toEqual({ ...queue, mode: "off" });
  });

  it("is written from the text", () => {
    const yaml = "repositories:\n  - repository: acme/web\n    required_checks: [web-ci]";
    expect(queueOf({ mode: "dry_run", yaml }, undefined)).toEqual({
      mode: "dry_run", repositories: [{ repository: "acme/web", required_checks: ["web-ci"] }],
    });
    expect(queueProblem({ mode: "dry_run", yaml })).toBeNull();
  });

  it("can be emptied", () => {
    expect(queueOf({ mode: "off", yaml: "" }, queue)).toEqual({ mode: "off", repositories: [] });
  });

  it.each([
    ["off", "repositories: [", "not a YAML mapping"],
    ["off", "- acme/api", "not a YAML mapping"],
    ["off", "mode: dry_run", "set the mode above"],
    ["off", "repositories: acme/api", "has to be a list"],
    ["off", "repositories: [acme/api]", "is not owner/name"],
    ["off", "repositories: [{repository: acme/*, required_checks: [a]}]", "is not owner/name"],
    ["off", "repositories: [{repository: acme/api}]", "needs required_checks"],
    ["dry_run", "", "name the repositories"],
  ])("refuses %s with %s", (mode, yaml, why) => {
    expect(queueProblem({ mode, yaml })).toContain(why);
  });

  it("says when somebody else changed it, too", () => {
    const [base, mine, theirs] = [toDraft(view(queue)), toDraft(view(queue)), toDraft(view({ ...queue, mode: "on" }))];
    expect(rebaseDraft(base, mine, theirs).draft.queue.mode).toBe("on");
    mine.queue.yaml += "\n";
    expect(rebaseDraft(base, mine, theirs).clashes).toEqual(["merge queue"]);
    expect(rebaseDraft(base, mine, theirs).draft.queue).toEqual(mine.queue);
    expect(rebaseDraft(base, theirs, theirs).clashes).toEqual([]);
    mine.queue = { ...base.queue, mode: "off" };
    expect(rebaseDraft(base, mine, theirs)).toMatchObject({ draft: { queue: { mode: "off" } }, clashes: ["merge queue"] });
  });
});

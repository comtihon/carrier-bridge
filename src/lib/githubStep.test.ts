import { describe, it, expect } from "vitest";
import { githubStepProblems, withOperation } from "./githubStep";

describe("githubStepProblems", () => {
  it.each([
    [{}, []],
    [{ operation: "check_pr_open" }, []],
    [{ operation: "from_a_newer_backend" }, []],
    [{ operation: "comment", text: " " }, ["Text is required."]],
    [{ operation: "add_labels", labels: " , " }, ["At least one label is required."]],
    [{ operation: "remove_labels", labels: ["a"] }, []],
    [{ operation: "check_change" }, ["Proposed change is required.", "At least one path is required."]],
    [{ operation: "commit_change" }, ["Proposed change is required.", "Check result is required.", "At least one path is required."]],
    [{ operation: "check_change", change: { edits: [] }, paths: "a.yml, b.yml" }, []],
    [{ operation: "check_change", change: "{w.proposed_change}", paths: ["{p}"], allow: [] },
      ["Paths are fixed: they take no { }.", "Allow at least one kind of edit."]],
    [{ operation: "dismiss_reviews" }, []],
    [{ operation: "submit_review" },
      ["Text is required.", "Verdict is required.", "Expected head commit is required.", "Expected base branch is required."]],
    [{ operation: "submit_review", verdict: "approve", text: "ok", expected_head_sha: "{l.sha}", expected_base_branch: "main", approve_when_ready: "ok" },
      ["Approve when ready is only for the verdict comment."]],
  ])("%j", (step, problems) => expect(githubStepProblems(step)).toEqual(problems));
});

describe("withOperation", () => {
  const change = { change: "{w.proposed_change}", paths: ["a"], allow: ["scripts"] };

  it("drops what the new operation does not take and keeps the rest", () => {
    const commit = { operation: "commit_change", app: "workflows", checked: "{check.result}", ...change, repo: "a/b", later: 1 };
    expect(withOperation(commit, "check_change")).toEqual({ operation: "check_change", ...change, repo: "a/b", later: 1 });
    expect(withOperation(commit, "comment")).toEqual({ operation: "comment", app: "workflows", repo: "a/b", later: 1 });
  });

  it("keeps what was looked at when a review follows, and drops the verdict after it", () => {
    const subject = { expected_head_sha: "{l.sha}", expected_base_branch: "main" };
    expect(withOperation({ operation: "check_mergeable", wait_for_checks: true, ...subject }, "submit_review")).toEqual({ operation: "submit_review", ...subject });
    const review = { operation: "submit_review", verdict: "comment", approve_when_ready: "ok", text: "t", ...subject };
    expect(withOperation(review, "dismiss_reviews")).toEqual({ operation: "dismiss_reviews", expected_base_branch: "main" });
    expect(withOperation({ operation: "dismiss_reviews", all: true }, "check_mergeable")).toEqual({ operation: "check_mergeable" });
  });

  it("drops nothing for an operation it does not know", () => {
    expect(withOperation({ operation: "check_change", ...change }, "newer")).toEqual({ operation: "newer", ...change });
  });
});

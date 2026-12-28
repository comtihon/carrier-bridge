/** The `github` step's panel: fields per operation, and what a load and save keeps. */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { SWRConfig } from "swr";

vi.mock("@/lib/oidc", () => ({ getAccessToken: vi.fn(async () => undefined) }));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, listGitHubAppNames: vi.fn() };
});

import * as api from "@/lib/api";
import { GITHUB_OPERATIONS } from "@/lib/passthroughStep";
import { GithubStepFields } from "./GithubStepFields";
import { apiWorkflowToEditable, editableToApiPayload } from "./WorkflowEditor";

type Fields = Record<string, unknown>;
const saved = vi.fn<(fields: Fields) => void>();
const last = () => saved.mock.calls.at(-1)?.[0];

function Panel({ initial, readonly }: { initial: Fields; readonly?: boolean }) {
  const [value, setValue] = useState(initial);
  return <GithubStepFields value={value} readonly={readonly} onChange={(next) => { saved(next); setValue(next); }} />;
}

function show(initial: Fields, readonly = false) {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><Panel initial={initial} readonly={readonly} /></SWRConfig>,
  );
}

const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.listGitHubAppNames).mockResolvedValue(["workflows"]);
});

const STEPS: Record<(typeof GITHUB_OPERATIONS)[number], Fields> = {
  get_issue: {},
  comment: { app: "talk", text: "hello" },
  add_labels: { labels: ["a", "b"] },
  remove_labels: { labels: "a, b" },
  check_pr_open: {},
  merge: { wait_seconds: 900, poll_seconds: 30, merge_method: "squash" },
  sync_branch: { fallback_app: "workflows", wait_seconds: "{limits.wait}" },
  check_mergeable: { wait_for_checks: true, expected_head_sha: "{sync.result.head_sha}", expected_base_branch: "staging" },
  check_change: { change: "{work.proposed_change}", paths: [".github/workflows/*.yml"], allow: ["scripts", "future_kind"] },
  commit_change: { app: "workflows", change: "{work.proposed_change}", checked: "{check}", paths: ["ci/{a,b}.yml"] },
  submit_review: {
    verdict: "comment", text: "wait", approve_when_ready: "fine",
    expected_head_sha: "{look.result.head_sha}", expected_base_branch: "{look.result.base_branch}",
  },
  dismiss_reviews: { all: true, expected_base_branch: "{look.result.base_branch}" },
};

describe("round trip", () => {
  it.each(GITHUB_OPERATIONS)("keeps every field of %s, known or not", async (operation) => {
    const step = { id: "s", type: "github", operation, ...STEPS[operation], ignore_errors: true, from_a_newer_backend: { x: [1] }, next: "END" };
    const loaded = apiWorkflowToEditable({ id: "w", name: "W", steps: [step] });
    expect((editableToApiPayload(loaded).steps as Fields[])[0]).toMatchObject(step);

    const { id: _id, type: _type, next: _next, ...fields } = step;
    show(fields);
    await screen.findByLabelText("Operation");
    expect(saved).not.toHaveBeenCalled();
    type("Output key", "out");
    expect(last()).toEqual({ ...fields, output_key: "out" });
  });
});

describe("the GitHub App", () => {
  it("is the main one until another is chosen", async () => {
    show({ operation: "commit_change" });
    await screen.findByRole("option", { name: "workflows" });
    expect(screen.getByLabelText("GitHub App")).toHaveValue("");
    type("GitHub App", "workflows");
    expect(last()).toEqual({ operation: "commit_change", app: "workflows" });
    type("GitHub App", "");
    expect(last()).toEqual({ operation: "commit_change" });
  });

  it("marks a name this carrier does not know and keeps it", async () => {
    show({ operation: "sync_branch", fallback_app: "gone" });
    expect(await screen.findByRole("option", { name: "gone (not configured)" })).toBeInTheDocument();
    expect(screen.getByLabelText("Fallback App")).toHaveValue("gone");
    expect(screen.getByLabelText("GitHub App")).toHaveValue("");
  });

  it("does not call a name unknown when the names could not be loaded", async () => {
    vi.mocked(api.listGitHubAppNames).mockRejectedValue(new Error("offline"));
    show({ operation: "comment", app: "workflows" });
    expect(await screen.findByText(/offline/)).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "workflows" })).toBeInTheDocument();
  });

  it("is not offered on an older backend, nor for operations that only read", async () => {
    vi.mocked(api.listGitHubAppNames).mockResolvedValue(null);
    show({ operation: "merge" });
    await vi.waitFor(() => expect(screen.queryByLabelText("GitHub App")).toBeNull());
    type("Operation", "check_mergeable");
    expect(screen.queryByLabelText("GitHub App")).toBeNull();
  });
});

describe("waiting", () => {
  it("says the operation's defaults without writing them", () => {
    show({ operation: "check_mergeable" });
    expect(screen.getByText("default 300, max 7200")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Wait until all checks are done"));
    expect(last()).toEqual({ operation: "check_mergeable", wait_for_checks: true });
  });

  it("shows and edits a template", () => {
    show({ operation: "sync_branch", wait_seconds: "{limits.wait}" });
    expect(screen.getByLabelText("Wait for GitHub (s)")).toHaveValue("{limits.wait}");
    type("Wait for GitHub (s)", "60");
    expect(last()).toEqual({ operation: "sync_branch", wait_seconds: 60 });
  });
});

describe("reviews", () => {
  it("asks for what a review needs", () => {
    show({ operation: "submit_review" });
    expect(screen.getByRole("alert")).toHaveTextContent(/Verdict is required.*Expected base branch is required/);
    expect(screen.queryByLabelText("Approve when ready")).toBeNull();
    type("Verdict", "comment");
    type("Text", "Waiting for the checks.");
    type("Approve when ready", "Fine.");
    type("Expected head commit", "{look.result.head_sha}");
    type("Expected base branch", "{look.result.base_branch}");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(last()).toEqual({
      operation: "submit_review", verdict: "comment", text: "Waiting for the checks.", approve_when_ready: "Fine.",
      expected_head_sha: "{look.result.head_sha}", expected_base_branch: "{look.result.base_branch}",
    });
  });

  it("lets a text that does not fit the verdict be removed", () => {
    show({ operation: "submit_review", verdict: "approve", text: "t", expected_head_sha: "a", expected_base_branch: "b", approve_when_ready: "x" });
    expect(screen.getByRole("alert")).toHaveTextContent("only for the verdict comment");
    type("Approve when ready", "");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(last()).not.toHaveProperty("approve_when_ready");
  });

  it("takes back all approvals, or those for another base branch", () => {
    show({ operation: "dismiss_reviews" });
    type("Expected base branch", "staging");
    fireEvent.click(screen.getByLabelText(/^Take back all approvals/));
    expect(last()).toEqual({ operation: "dismiss_reviews", expected_base_branch: "staging", all: true });
  });
});

describe("checking a change", () => {
  it("takes paths one per line, as typed", () => {
    show({ operation: "check_change" });
    type("Paths", ".github/workflows/*.yml\n\nci/{a,b}.yml\n");
    expect(screen.getByLabelText("Paths")).toHaveValue(".github/workflows/*.yml\n\nci/{a,b}.yml\n");
    expect(last()).toEqual({ operation: "check_change", paths: [".github/workflows/*.yml", "ci/{a,b}.yml"] });
  });

  it("starts from the default kinds and warns about scripts", () => {
    show({ operation: "check_change" });
    expect(screen.getByLabelText(/^Action versions/)).toBeChecked();
    const scripts = screen.getByLabelText(/^Scripts/);
    expect(scripts).not.toBeChecked();
    expect(screen.queryByRole("note")).toBeNull();
    fireEvent.click(scripts);
    expect(screen.getByRole("note")).toHaveTextContent(/runs in CI with its secrets/);
    expect(last()?.allow).toEqual(["action_versions", "tool_versions", "image_versions", "scripts"]);
    fireEvent.click(scripts);
    expect(last()).toEqual({ operation: "check_change" });
  });

  it("can allow nothing, and keeps kinds it does not know", () => {
    show({ operation: "commit_change", allow: ["action_versions", "future_kind"] });
    expect(screen.getByText(/future_kind/)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/^Action versions/));
    expect(last()?.allow).toEqual(["future_kind"]);
  });

  it("is read-only when the editor is", () => {
    show({ operation: "commit_change", paths: ["a"] }, true);
    for (const label of ["Paths", "Proposed change", "Check result", /^Scripts/]) expect(screen.getByLabelText(label)).toBeDisabled();
  });
});

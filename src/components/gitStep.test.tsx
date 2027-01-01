/** The `git` step: in the palette, in its panel, in a save, and in what later steps are offered. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { SWRConfig } from "swr";

// React Flow measures its pane; jsdom has no ResizeObserver.
vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });

vi.mock("@/lib/oidc", () => ({ getAccessToken: vi.fn(async () => undefined) }));
vi.mock("@/lib/api", async () => ({
  ...(await vi.importActual<typeof import("@/lib/api")>("@/lib/api")),
  listAgents: vi.fn(async () => []),
  listDatasources: vi.fn(async () => []),
  listEvents: vi.fn(async () => []),
  listMcpIntegrations: vi.fn(async () => []),
  listAgentTools: vi.fn(async () => []),
  listConfigKeys: vi.fn(async () => []),
  listServiceIdentities: vi.fn(async () => ({ enabled: false, identities: [], default_identity: null, error: null })),
  listGitHubAppNames: vi.fn(async () => ["reviews"]),
  listStepTypes: vi.fn(),
}));

import * as api from "@/lib/api";
import { gitStepProblems } from "@/lib/gitStep";
import type { EditableNodeConfig, EditableWorkflowDefinition } from "@/lib/types";
import { upstreamStatePaths } from "./DataStepFields";
import { WorkflowEditor, apiWorkflowToEditable, editableToApiPayload } from "./WorkflowEditor";

type Fields = Record<string, unknown>;
const onSave = vi.fn<(wf: EditableWorkflowDefinition) => void>();

function Host({ initial }: { initial: EditableWorkflowDefinition }) {
  const [workflow, setWorkflow] = useState(initial);
  return <WorkflowEditor workflow={workflow} onSave={(wf) => { onSave(wf); setWorkflow({ ...wf, isNew: false }); }} />;
}

function show(steps: Fields[]) {
  const initial = apiWorkflowToEditable({ id: "w", name: "W", steps });
  render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><Host initial={initial} /></SWRConfig>);
}

async function open(step: Fields) {
  show([step]);
  fireEvent.click(await screen.findByText("Read"));
  await screen.findByTestId("git-step-fields");
  await screen.findByRole("option", { name: "reviews" });
}

function saved(): Fields[] {
  fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
  return editableToApiPayload(onSave.mock.calls.at(-1)![0]).steps as Fields[];
}

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const make = (fields: Fields = {}): Fields => ({ id: "change", type: "git", name: "Read", operation: "read_change", ...fields, next: "END" });

const FULL = {
  repo: "{look.repo}", number: 7, expected_head_sha: "{look.result.head_sha}", expected_base_branch: "staging",
  max_chars: 50000, skip_diffs: { add: ["docs/api/**", "*.snap"], remove: ["*.pb.go"] }, app: "reviews",
  wait_seconds: "{limits.wait}", poll_seconds: 5, output_key: "pr", ignore_errors: true,
  retry: { max_attempts: 2 }, from_a_newer_backend: { x: [1] },
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.listStepTypes).mockResolvedValue([{ type: "github" }, { type: "github_trigger" }, { type: "git" }]);
});

describe("the palette", () => {
  it("adds a git step that reads a change", async () => {
    show([]);
    fireEvent.click(await screen.findByRole("button", { name: /Git$/ }));
    await screen.findByTestId("git-step-fields");
    expect(saved()).toEqual([{ id: expect.any(String), type: "git", name: "Git", operation: "read_change", next: "END" }]);
  });

  it.each([
    ["an older backend", ["github", "github_trigger"]],
    ["a backend without GitHub", ["git"]],
  ])("does not offer it on %s", async (_name, types) => {
    vi.mocked(api.listStepTypes).mockResolvedValue(types.map((t) => ({ type: t })));
    show([]);
    await act(async () => {});
    expect(screen.queryByRole("button", { name: /Git$/ })).toBeNull();
  });
});

describe("the panel", () => {
  it("shows a stored step and saves it unchanged", async () => {
    await open(make(FULL));
    expect(screen.getByLabelText("Repository")).toHaveValue("{look.repo}");
    expect(screen.getByLabelText("Characters of each text")).toHaveValue(50000);
    expect(screen.getByLabelText("Leave out diffs of")).toHaveValue("docs/api/**\n*.snap");
    expect(screen.getByLabelText("Always show diffs of")).toHaveValue("*.pb.go");
    expect(screen.getByLabelText("Reviews by")).toHaveValue("reviews");
    expect(screen.getByLabelText("Wait for an answer (s)")).toHaveValue("{limits.wait}");
    expect(screen.getByLabelText(/^Continue on an error/)).toBeChecked();
    expect(saved()).toEqual([make(FULL)]);
  });

  it("changes only what is edited", async () => {
    await open(make(FULL));
    type("Characters of each text", "20000");
    type("Leave out diffs of", "*.snap\n\n");
    type("Output key", "");
    fireEvent.click(screen.getByLabelText(/^Continue on an error/));
    const { output_key: _key, ignore_errors: _ignore, ...rest } = FULL;
    expect(saved()).toEqual([make({ ...rest, max_chars: 20000, skip_diffs: { add: ["*.snap"], remove: ["*.pb.go"] } })]);
  });

  it("removes skip_diffs with its last pattern", async () => {
    await open(make({ skip_diffs: { add: ["a"] } }));
    type("Always show diffs of", "b");
    type("Leave out diffs of", "");
    expect(saved()).toEqual([make({ skip_diffs: { remove: ["b"] } })]);
    type("Always show diffs of", "");
    expect(saved()).toEqual([make()]);
  });

  it("names the outputs under the step's key", async () => {
    await open(make());
    expect(screen.getByText("{change.result.text}")).toBeInTheDocument();
    type("Output key", "pr");
    expect(screen.getByText("{pr.result.text}")).toBeInTheDocument();
    expect(screen.getByText("{pr.result.since.text}")).toBeInTheDocument();
  });

  it("keeps an operation it does not know", async () => {
    await open(make({ operation: "read_more" }));
    expect(screen.getByLabelText("Operation")).toHaveValue("read_more");
    expect(saved()).toEqual([make({ operation: "read_more" })]);
  });
});

it("says what the backend would refuse", () => {
  const ok = [{}, { max_chars: "{limit}" }, { max_chars: 5000 }, { max_chars: "500000" }, { skip_diffs: { add: ["*.a"] } }, { app: "x", max_chars: null }];
  for (const step of ok) expect(gitStepProblems(step)).toEqual([]);
  const wrong = [{ max_chars: 4999 }, { max_chars: 500001 }, { max_chars: 6000.5 }, { skip_diffs: { remove: ["{x}"] } }, { app: "{x}" }];
  for (const step of wrong) expect(gitStepProblems(step)).toHaveLength(1);
});

describe("suggestions for a later data step", () => {
  const paths = (...nodes: EditableNodeConfig[]) =>
    upstreamStatePaths([...nodes, { id: "d", type: "data", name: "D" }], nodes.map((n) => ({ id: n.id, source: n.id, target: "d" })), "d");

  it("has what a git step stores, under its id or its output key", () => {
    const at = (passthrough: Fields) => paths({ id: "change", type: "git", name: "G", passthrough });
    expect(at({})).toEqual(expect.arrayContaining(["state.change", "state.change.result.text", "state.change.result.files"]));
    expect(at({ output_key: "pr" })).toContain("state.pr.result.text");
    expect(at({ output_key: "pr" })).not.toContain("state.change");
  });

  it("follows an edited output key of a github step", () => {
    expect(paths({ id: "g", type: "github", name: "G", output_key: "old", passthrough: { output_key: "new" } })).toEqual(["state.new"]);
  });
});

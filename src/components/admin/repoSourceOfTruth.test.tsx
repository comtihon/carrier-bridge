import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    listDefinitionRepos: vi.fn(), updateDefinitionRepo: vi.fn(async () => ({})),
    listTeams: vi.fn(async () => []), listUsers: vi.fn(async () => []),
    supportsRepoBackup: vi.fn(async () => false),
    getRepoConflict: vi.fn(), resolveRepoConflict: vi.fn(async () => ({})), confirmRepoDeletions: vi.fn(async () => ({})),
  };
});

import * as api from "@/lib/api";
import type { DefinitionRepo } from "@/lib/api";
import { isSourceReadOnly, newRepoDraft, repoDraftOf, repoPayload, sourceHint, validateRepoDraft } from "@/lib/definitionRepos";
import { DefinitionReposAdmin } from "./DefinitionReposAdmin";

const repo = (over: Partial<DefinitionRepo> = {}): DefinitionRepo => ({
  id: "conf", name: "Config", url: "https://git.example.com/o/conf.git", ref: "main", path: "", mode: "backup", source_of_truth: "carrier",
  visibility: "public", trusted: true, prune: true, enabled: true, poll_interval_s: 300, auth: { kind: "none" }, status: { state: "ok" }, ...over,
});

const show = () => render(
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><DefinitionReposAdmin me={null} /></SWRConfig>,
);

beforeEach(() => vi.clearAllMocks());

describe("source of truth", () => {
  it("is sent only when the admin changed it, and never together with the mode", async () => {
    vi.mocked(api.listDefinitionRepos).mockResolvedValue([repo()]);
    show();
    expect(await screen.findByText("Carrier (backup)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit Config" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.updateDefinitionRepo).toHaveBeenCalledTimes(1));
    const [, unchanged] = vi.mocked(api.updateDefinitionRepo).mock.calls[0];
    expect(unchanged).not.toHaveProperty("mode");
    expect(unchanged).not.toHaveProperty("source_of_truth");
    fireEvent.click(await screen.findByRole("button", { name: "Edit Config" }));
    fireEvent.click(screen.getByRole("radio", { name: "Git" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.updateDefinitionRepo).toHaveBeenLastCalledWith("conf", expect.objectContaining({ source_of_truth: "git" })));
  });

  it("is hidden on an older backend, which is still sent the mode", async () => {
    vi.mocked(api.listDefinitionRepos).mockResolvedValue([repo({ mode: "read_only", source_of_truth: undefined })]);
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Edit Config" }));
    expect(screen.queryByText("Source of truth")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.updateDefinitionRepo).toHaveBeenCalledWith("conf", expect.objectContaining({ mode: "read_only" })));
  });

  it("is offered for the first repository when the backend knows it", async () => {
    vi.mocked(api.listDefinitionRepos).mockResolvedValue([]);
    vi.mocked(api.supportsRepoBackup).mockResolvedValue(true);
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Add repository" }));
    expect(await screen.findByRole("group", { name: "Source of truth" })).toBeInTheDocument();
  });

  it("keeps an edits-only repository until the admin wants new items sent too", () => {
    const old = repo({ mode: "read_write", source_of_truth: "both" });
    const draft = repoDraftOf(old);
    expect(repoPayload(draft, false, { existing: old })).not.toHaveProperty("source_of_truth");
    expect(repoPayload({ ...draft, sendNewItems: true }, false, { existing: old }).source_of_truth).toBe("both");
    expect(repoPayload(newRepoDraft("u"), true, { existing: null }).source_of_truth).toBe("git");
  });

  it("needs a branch and shared items to write to git", () => {
    const draft = { ...repoDraftOf(repo()), ref: "a".repeat(40), visibility: "private" as const, ownerId: "u" };
    expect(Object.keys(validateRepoDraft(draft, repo(), true))).toEqual(expect.arrayContaining(["ref", "visibility"]));
    expect(validateRepoDraft({ ...draft, sourceOfTruth: "git" }, repo(), true)).toEqual({});
    const editsOnly = repo({ mode: "read_write", source_of_truth: "both" });
    expect(validateRepoDraft({ ...draft, sourceOfTruth: "both" }, editsOnly, true)).toEqual({});
  });

  it("does not lock items of repositories that take changes from carrier", () => {
    const source = { repo_id: "conf", repo_name: "Config", path: "agents/a.yaml", commit: "abc", mode: "backup" as const };
    expect(isSourceReadOnly(source)).toBe(false);
    expect(isSourceReadOnly({ ...source, mode: "both" })).toBe(false);
    expect(sourceHint(source)).toBe("Changes are saved to repository Config too.");
  });
});

describe("sync status", () => {
  const status: DefinitionRepo["status"] = {
    state: "ok", pending: 3,
    conflicts: [{ kind: "agent", id: "x", path: "agents/x.yaml", reason: "changed on both sides" }],
    blocked: [{ kind: "script", id: "y", path: "scripts/y.yaml", reason: "looks like it holds a credential" }],
    warnings: [{ path: "agents/z.yaml", error: "a change in git was replaced" }],
    held_deletions: { in_git: ["script:a"], in_carrier: ["agent:b"] },
  };

  beforeEach(async () => {
    vi.mocked(api.listDefinitionRepos).mockResolvedValue([repo({ status })]);
    show();
    expect(await screen.findByText("3 changes waiting to be saved to git")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "1 conflict · 2 deletions to confirm · 1 not saved to git · 1 warning" }));
    expect(screen.getByTestId("repo-details-conf")).toHaveTextContent("looks like it holds a credential");
  });

  it("resolves a conflict with both versions in view", async () => {
    vi.mocked(api.getRepoConflict).mockResolvedValue({ kind: "agent", id: "x", path: "agents/x.yaml", carrier: "name: New", git: null });
    fireEvent.click(screen.getByRole("button", { name: "Resolve agents/x.yaml" }));
    const dialog = screen.getByRole("dialog", { name: "Conflict in agents/x.yaml" });
    expect(await within(dialog).findByText("name: New")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Delete it everywhere" })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep carrier's version" }));
    await waitFor(() => expect(api.resolveRepoConflict).toHaveBeenCalledWith("conf", "agent", "x", "carrier"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("confirms exactly the deletions it showed", async () => {
    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete 2 items" }));
    await waitFor(() => expect(api.confirmRepoDeletions).toHaveBeenCalledWith("conf", ["script:a", "agent:b"]));
  });
});

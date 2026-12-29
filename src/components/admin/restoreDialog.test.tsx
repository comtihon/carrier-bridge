import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";

vi.mock("@/lib/api", async () => ({
  ...(await vi.importActual<typeof import("@/lib/api")>("@/lib/api")),
  listDefinitionRepos: vi.fn(), listTeams: vi.fn(async () => []), listUsers: vi.fn(async () => []),
  supportsRepoBackup: vi.fn(async () => true), deleteDefinitionRepo: vi.fn(async () => {}),
}));
vi.mock("@/lib/repoRestoreApi", () => ({ previewRestore: vi.fn(), restoreFromRepo: vi.fn() }));

import { ApiError, listDefinitionRepos, type DefinitionRepo } from "@/lib/api";
import { previewRestore, restoreFromRepo, type RestoreItem } from "@/lib/repoRestoreApi";
import { DefinitionReposAdmin } from "./DefinitionReposAdmin";

const repo = (over: Partial<DefinitionRepo>): DefinitionRepo => ({
  id: "conf", name: "Config", url: "https://git.example.com/o/conf.git", ref: "main", path: "", mode: "backup", source_of_truth: "carrier",
  visibility: "public", trusted: true, prune: true, enabled: true, poll_interval_s: 300, auth: { kind: "none" }, status: { state: "ok" }, ...over,
});
const item = (over: Partial<RestoreItem>): RestoreItem => ({
  kind: "agent", id: "a", name: "A", path: "agents/a.yaml", action: "create", reason: null, was_enabled: false, ...over,
});
const ITEMS = [
  item({ id: "coder", name: "Coder" }),
  item({ kind: "workflow", id: "deps", name: "Dependencies", action: "replace", was_enabled: true }),
  item({ kind: "script", id: "same", name: "Unchanged", action: "same" }),
  item({ kind: "", id: "", name: "", path: "agents/broken.yaml", action: "blocked", reason: "not valid YAML" }),
];

async function open() {
  render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><DefinitionReposAdmin me={null} /></SWRConfig>);
  fireEvent.click(await screen.findByRole("button", { name: "Restore from Config" }));
  await screen.findByLabelText(/Coder/);
  return screen.getByRole("dialog");
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(listDefinitionRepos).mockResolvedValue([repo({}), repo({ id: "git", name: "Shared", mode: "read_only", source_of_truth: "git" })]);
  vi.mocked(previewRestore).mockResolvedValue({ commit: "c1", items: ITEMS });
  vi.mocked(restoreFromRepo).mockResolvedValue({ restored: ["workflow:deps"], failed: [{ path: "agents/x.yaml", error: "unknown pool" }] });
});

describe("restore from a backup", () => {
  it("restores what was chosen, with workflows off, and says what failed", async () => {
    const dialog = await open();
    expect(screen.queryByRole("button", { name: "Restore from Shared" })).toBeNull();
    expect(within(dialog).getByRole("button", { name: "Restore 0 items" })).toBeDisabled();
    expect(within(dialog).queryByLabelText(/Unchanged/)).toBeNull();
    expect(dialog).toHaveTextContent("not valid YAML");
    expect(within(dialog).getByLabelText(/^Switch on workflows/)).not.toBeChecked();
    fireEvent.click(within(dialog).getByLabelText(/Dependencies/));
    fireEvent.click(within(dialog).getByRole("button", { name: "Restore 1 item" }));
    expect(await within(dialog).findByRole("status")).toHaveTextContent("unknown pool");
    expect(restoreFromRepo).toHaveBeenCalledWith("conf", { commit: "c1", items: ["workflow:deps"], enable_workflows: false });
  });

  it("asks to look again when the backup moved on, and keeps the choice", async () => {
    vi.mocked(restoreFromRepo).mockRejectedValueOnce(new ApiError(409, "git has a newer commit"));
    const dialog = await open();
    fireEvent.click(within(dialog).getByLabelText(/Coder/));
    fireEvent.click(within(dialog).getByRole("button", { name: "Restore 1 item" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("git has a newer commit");
    expect(within(dialog).getByRole("button", { name: "Restore 1 item" })).toBeDisabled();

    vi.mocked(previewRestore).mockResolvedValue({ commit: "c2", items: ITEMS });
    fireEvent.click(within(dialog).getByRole("button", { name: "Read the backup again" }));
    expect(await within(dialog).findByLabelText(/Coder/)).toBeChecked();
    fireEvent.click(within(dialog).getByRole("button", { name: "Restore 1 item" }));
    await waitFor(() => expect(restoreFromRepo).toHaveBeenLastCalledWith("conf", { commit: "c2", items: ["agent:coder"], enable_workflows: false }));
  });
});

describe("deleting a repository", () => {
  it("does not threaten the items of a backup", async () => {
    render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><DefinitionReposAdmin me={null} /></SWRConfig>);
    fireEvent.click(await screen.findByRole("button", { name: "Delete Config" }));
    const dialog = screen.getByRole("alertdialog", { name: "Delete Config" });
    expect(dialog).toHaveTextContent("All items stay in carrier");
    expect(within(dialog).queryByRole("checkbox")).toBeNull();
  });
});

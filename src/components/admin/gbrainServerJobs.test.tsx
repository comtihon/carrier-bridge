/**
 * Server-wide gbrain jobs: the brains each is enabled for, saved per click
 * without losing another click or a brain that cannot be read now.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";

vi.mock("@/lib/gbrainJobsApi", async () => ({
  ...(await vi.importActual<typeof import("@/lib/gbrainJobsApi")>("@/lib/gbrainJobsApi")),
  getGbrainServerJobs: vi.fn(),
  saveGbrainServerJob: vi.fn(),
}));
vi.mock("@/lib/api", async () => ({
  ...(await vi.importActual<typeof import("@/lib/api")>("@/lib/api")),
  listBrains: vi.fn(),
  listTeams: vi.fn(async () => []),
  listDefaultWorkflows: vi.fn(async () => []),
  getGbrainSettings: vi.fn(async () => { throw new Error("not in this test"); }),
}));

import { ApiError, listBrains, type BrainEntry, type BrainsOverview } from "@/lib/api";
import { getGbrainServerJobs, saveGbrainServerJob, type GbrainServerJobs as Doc } from "@/lib/gbrainJobsApi";
import { GbrainAdmin } from "./GbrainAdmin";
import { GbrainServerJobs } from "./GbrainServerJobs";

const brain = (id: string, name: string): BrainEntry => ({
  id, scope: id === "global" ? "global" : "team", team_id: id === "global" ? null : id, team_name: null, name,
  source: "ui", status: "ok", detail: null, write_namespace: "carrier",
});
const overview = (can_configure = true): BrainsOverview => ({
  brains: [brain("global", "Default"), brain("t1", "Alpha"), brain("t2", "Beta"), brain("t3", "Gamma")],
  can_configure, legacy: false, unknown: false,
});

/** The backend: t3 cannot be read, so no server lists it. */
let stored: Record<string, string[]>;
const doc = (): Doc => ({
  jobs: Object.entries(stored).map(([key, brains]) => ({ key, name: `Job ${key}`, description: `Does ${key}.`, phases: [key], brains: [...brains] })),
  servers: [
    { server: "one.example.com:443/mcp", brains: [{ id: "global", name: "Default" }, { id: "t1", name: "Alpha" }] },
    { server: "two.example.com:443/mcp", brains: [{ id: "t2", name: "Beta" }] },
  ],
});
const saved = async (key: string, brains: string[]) => {
  stored[key] = brains;
  return doc();
};

const show = (ui = <GbrainServerJobs overview={overview()} />) =>
  render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{ui}</SWRConfig>);
const box = (name: string) => screen.getByRole("checkbox", { name });
const idle = () => waitFor(() => expect(screen.queryByText("Saving…")).toBeNull());

beforeEach(() => {
  vi.clearAllMocks();
  stored = { embed: ["global", "t3"], sync: [] };
  vi.mocked(getGbrainServerJobs).mockImplementation(async () => doc());
  vi.mocked(saveGbrainServerJob).mockImplementation(saved);
  vi.mocked(listBrains).mockResolvedValue(overview());
});

describe("server-wide gbrain jobs", () => {
  it("shows the brains per job and server, and that a workflow is still needed", async () => {
    show();
    const embed = within(await screen.findByRole("group", { name: "Job embed on one.example.com:443/mcp" }));
    expect(embed.getByRole("checkbox", { name: "Job embed for Default" })).toBeChecked();
    expect(embed.getByRole("checkbox", { name: "Job embed for Alpha" })).not.toBeChecked();
    expect(screen.getAllByText("two.example.com:443/mcp")).toHaveLength(2);
    expect(screen.getByTestId("server-job-sync")).toHaveTextContent("Runs nowhere");
    expect(screen.getByText(/a workflow that is switched on is still needed/)).toBeInTheDocument();
  });

  it("names no server when there is only one", async () => {
    vi.mocked(getGbrainServerJobs).mockResolvedValue({ ...doc(), servers: doc().servers.slice(0, 1) });
    show();
    await screen.findByRole("checkbox", { name: "Job embed for Alpha" });
    expect(screen.queryByText("one.example.com:443/mcp")).toBeNull();
  });

  it("saves a click and keeps a brain that is unavailable", async () => {
    show();
    await screen.findByRole("table");
    const gone = box("Job embed for Gamma (unavailable)");
    expect(gone).toBeChecked();
    expect(gone).toBeDisabled();
    fireEvent.click(box("Job embed for Beta"));
    expect(box("Job embed for Beta")).toBeChecked();
    expect(within(screen.getByTestId("server-job-embed")).getByRole("status")).toHaveTextContent("Saving…");
    await idle();
    expect(saveGbrainServerJob).toHaveBeenCalledExactlyOnceWith("embed", ["global", "t3", "t2"]);
    expect(box("Job embed for Beta")).toBeChecked();
    expect(box("Job embed for Gamma (unavailable)")).toBeChecked();
  });

  it("loses no click while an earlier one is being saved, in the same job or another", async () => {
    let answer = () => {};
    vi.mocked(saveGbrainServerJob).mockImplementationOnce(async (key, brains) => {
      await new Promise<void>((resolve) => { answer = resolve; });
      return saved(key, brains);
    });
    show();
    await screen.findByRole("table");
    fireEvent.click(box("Job embed for Alpha"));
    fireEvent.click(box("Job embed for Beta"));
    fireEvent.click(box("Job sync for Beta"));
    await waitFor(() => expect(saveGbrainServerJob).toHaveBeenCalledTimes(1));
    for (const name of ["Job embed for Alpha", "Job embed for Beta", "Job sync for Beta"]) expect(box(name)).toBeChecked();
    answer();
    await idle();
    expect(stored).toEqual({ embed: ["global", "t3", "t1", "t2"], sync: ["t2"] });
    for (const name of ["Job embed for Alpha", "Job embed for Beta", "Job sync for Beta"]) expect(box(name)).toBeChecked();
  });

  it("ends where it began after a double click on one box", async () => {
    show();
    await screen.findByRole("table");
    fireEvent.click(box("Job sync for Beta"));
    fireEvent.click(box("Job sync for Beta"));
    await idle();
    expect(vi.mocked(saveGbrainServerJob).mock.calls).toEqual([["sync", ["t2"]], ["sync", []]]);
    expect(box("Job sync for Beta")).not.toBeChecked();
  });

  it("rolls back only the failed click and says which, until the next click", async () => {
    vi.mocked(saveGbrainServerJob).mockRejectedValueOnce(new ApiError(400, "unknown brains: t1"));
    show();
    await screen.findByRole("table");
    fireEvent.click(box("Job embed for Alpha"));
    fireEvent.click(box("Job embed for Beta"));
    await idle();
    expect(box("Job embed for Alpha")).not.toBeChecked();
    expect(box("Job embed for Beta")).toBeChecked();
    expect(stored.embed).toEqual(["global", "t3", "t2"]);
    expect(within(screen.getByTestId("server-job-embed")).getByRole("alert")).toHaveTextContent("Not saved for Alpha: unknown brains: t1");
    // What the backend has now is read again before the next save.
    expect(getGbrainServerJobs).toHaveBeenCalledTimes(2);

    fireEvent.click(box("Job embed for Alpha"));
    await idle();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(box("Job embed for Alpha")).toBeChecked();
  });

  it("shows why the jobs could not be loaded", async () => {
    vi.mocked(getGbrainServerJobs).mockRejectedValue(new ApiError(500, "the store does not answer"));
    show();
    expect(await screen.findByRole("alert")).toHaveTextContent("the store does not answer");
  });
});

describe("server-wide jobs on the gbrain page", () => {
  it.each([403, 404])("hides the section on a %i and keeps the rest of the page", async (status) => {
    vi.mocked(getGbrainServerJobs).mockRejectedValue(new ApiError(status, "no"));
    show(<GbrainAdmin />);
    expect(await screen.findByTestId("gbrain-default-workflows-all")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId("gbrain-server-jobs")).toBeNull());
    expect(getGbrainServerJobs).toHaveBeenCalled();
  });

  it("does not even ask for someone who cannot configure brains", async () => {
    vi.mocked(listBrains).mockResolvedValue(overview(false));
    show(<GbrainAdmin canConfigure={false} />);
    expect(await screen.findByTestId("brain-row-t1")).toBeInTheDocument();
    expect(screen.queryByTestId("gbrain-server-jobs")).toBeNull();
    expect(getGbrainServerJobs).not.toHaveBeenCalled();
  });
});

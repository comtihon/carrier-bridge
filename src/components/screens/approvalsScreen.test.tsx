import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";

vi.mock("@/lib/api", async () => ({
  ...await vi.importActual<typeof import("@/lib/api")>("@/lib/api"),
  getCurrentUser: vi.fn(), listApprovals: vi.fn(), listWorkflowRuns: vi.fn(),
}));

import { getCurrentUser, listApprovals, listWorkflowRuns, type CurrentUser } from "@/lib/api";
import { ShellNavContext, useShellNav } from "../shell/nav";
import { PANEL_SCREENS } from "../shell/panelScreens";
import { resetCurrentUserCache } from "../Visibility";

const CASE = {
  id: "c1", workflow_name: "Cleanup", step_id: "purge", operation: "drop_stale", datasource_name: "Files", affected_rows: 42,
  created_at: "2026-01-02T00:00:00Z", surface: "workflow",
};
const run = (id: string, updated_at: string, extra = {}) => ({
  id, workflow_name: `Flow ${id}`, status: "waiting_approval", can_approve: true, current_step: "ok", steps: [{ id: "ok", name: "Release it?" }],
  user_request: "", interrupt_payload: { target: "production" }, created_at: updated_at, updated_at, ...extra,
});
const openItem = vi.fn();
const Screen = PANEL_SCREENS.approvals!;
function WithNav() {
  return <ShellNavContext.Provider value={{ ...useShellNav(), openItem }}><Screen panel="approvals" /></ShellNavContext.Provider>;
}
function show(approvals?: string) {
  vi.mocked(getCurrentUser).mockResolvedValue({ sub: "u", name: "U", is_admin: false, auth_enabled: true, approvals } as CurrentUser);
  render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><WithNav /></SWRConfig>);
}

beforeEach(() => {
  vi.clearAllMocks();
  resetCurrentUserCache();
  vi.mocked(listApprovals).mockResolvedValue({ items: [CASE], total: 1, limit: 200, offset: 0 } as never);
  vi.mocked(listWorkflowRuns).mockResolvedValue({ total: 3, runs: [
    run("new", "2026-01-03T00:00:00Z"), run("old", "2026-01-01T00:00:00Z"), run("theirs", "2026-01-01T00:00:00Z", { can_approve: false }),
  ] } as never);
});

describe("the Approvals main screen", () => {
  it("lists cases and runs, the longest wait first, and opens them", async () => {
    show("team");
    await screen.findByText("Flow old");
    const rows = within(screen.getByRole("list", { name: "Waiting for you" })).getAllByRole("button");
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringMatching(/^Flow old · Release it\?target: production/),
      expect.stringMatching(/^Cleanup · purgedrop_stale on Files: 42 rows/),
      expect.stringMatching(/^Flow new/),
    ]);
    fireEvent.click(rows[0]);
    expect(openItem).toHaveBeenLastCalledWith({ kind: "run", id: "old" });
    fireEvent.click(rows[1]);
    expect(openItem).toHaveBeenLastCalledWith({ kind: "approval", item: CASE });
    expect(screen.queryByRole("button", { name: /^(Approve|Reject)/ })).toBeNull();
  });

  it("says when nothing waits", async () => {
    vi.mocked(listApprovals).mockResolvedValue({ items: [], total: 0, limit: 200, offset: 0 });
    vi.mocked(listWorkflowRuns).mockResolvedValue({ runs: [], total: 0 });
    show("all");
    expect(await screen.findByText("Nothing waits for you")).toBeInTheDocument();
  });

  it("lists the runs when the cases cannot be read, with the reason", async () => {
    vi.mocked(listApprovals).mockRejectedValue(new Error("approvals are disabled"));
    show("all");
    expect(await screen.findByText("Flow old")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("approvals are disabled");
  });

  it("lists only the cases of an older backend", async () => {
    show();
    expect(await screen.findByText("Cleanup")).toBeInTheDocument();
    expect(listWorkflowRuns).not.toHaveBeenCalled();
  });

  it("shows nothing to who may answer nothing", async () => {
    show("none");
    await waitFor(() => expect(getCurrentUser).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByText("Waiting for you")).toBeNull();
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";

vi.mock("@/lib/autocleanApi", () => ({
  getAutocleanSettings: vi.fn(), saveAutocleanSettings: vi.fn(async (value: unknown, version: number) => ({ value, version: version + 1 })), previewAutoclean: vi.fn(),
  getAutocleanOverview: vi.fn(), listAutocleanLog: vi.fn(), listAutocleanTrash: vi.fn(),
  restoreFromTrash: vi.fn(), listCleanPins: vi.fn(), setCleanPin: vi.fn(async () => {}),
}));
vi.mock("@/components/Visibility", () => ({ useCurrentUser: vi.fn() }));

import * as api from "@/lib/autocleanApi";
import type { AutocleanSettings } from "@/lib/autocleanApi";
import { ApiError, type CurrentUser } from "@/lib/api";
import { useCurrentUser } from "../Visibility";
import { NeverCleanToggle } from "../NeverCleanToggle";
import { AutocleanSection } from "./AutocleanSection";

const OFF: AutocleanSettings = {
  scripts: { mode: "disabled", days: 90 }, agents: { mode: "disabled", days: 90 },
  runs: { enabled: false, combine: "and", keep_latest: null, successful: false, failed: false, older_than: null },
};
const NOW = "2026-12-01T10:00:00Z";
const none = { count: 0, items: [], unknown: 0 };

const show = (ui = <AutocleanSection />) =>
  render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{ui}</SWRConfig>);
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.getAutocleanSettings).mockResolvedValue({ value: OFF, version: 3 });
  vi.mocked(api.getAutocleanOverview).mockResolvedValue({ last_run: null, usage_known: true, trash: 1, trash_days: 30 });
  vi.mocked(api.listCleanPins).mockResolvedValue([{ kind: "script", id: "norm", by: "Admin", at: NOW }]);
  vi.mocked(api.listAutocleanTrash).mockResolvedValue([
    { id: "t1", kind: "script", item_id: "old", name: "Old import", reason: "not used", deleted_at: NOW, expires_at: NOW },
  ]);
  vi.mocked(api.previewAutoclean).mockResolvedValue({
    scripts: { count: 1, items: [{ id: "a", name: "Nightly", last_used_at: null, reason: "in no workflow" }], unknown: 4 },
    agents: none,
    runs: { count: 7, workflows: [{ workflow_id: "w", name: "Report", count: 7, oldest: NOW, newest: NOW }] },
  });
});

describe("automatic cleanup", () => {
  it("is not there on a carrier without it", async () => {
    vi.mocked(api.getAutocleanSettings).mockResolvedValue(null);
    show();
    await waitFor(() => expect(api.getAutocleanSettings).toHaveBeenCalled());
    expect(screen.queryByText("Automatic cleanup")).toBeNull();
  });

  it("saves a rule that deletes only after its preview was confirmed", async () => {
    show();
    fireEvent.change(await screen.findByLabelText("Scripts"), { target: { value: "unreferenced" } });
    click("Preview and save");
    const dialog = await screen.findByRole("dialog");
    expect(api.saveAutocleanSettings).not.toHaveBeenCalled();
    const scripts = within(dialog).getByRole("region", { name: "Scripts" });
    expect(scripts).toHaveTextContent("last use unknown");
    expect(scripts).toHaveTextContent("4 with unknown last use are kept");
    expect(within(dialog).getByRole("region", { name: "Runs" })).toHaveTextContent("deleted for good");

    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(api.saveAutocleanSettings).not.toHaveBeenCalled();

    click("Preview and save");
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: /^Save and let carrier/ }));
    const wanted = { ...OFF, scripts: { mode: "unreferenced", days: 90 } };
    await waitFor(() => expect(api.saveAutocleanSettings).toHaveBeenCalledWith(wanted, 3));
    expect(api.previewAutoclean).toHaveBeenLastCalledWith(wanted);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("saves nothing when the preview fails", async () => {
    vi.mocked(api.previewAutoclean).mockRejectedValue(new Error("no database"));
    show();
    fireEvent.change(await screen.findByLabelText("Agents"), { target: { value: "unreferenced" } });
    click("Preview and save");
    expect(await screen.findByText("no database")).toBeInTheDocument();
    expect(api.saveAutocleanSettings).not.toHaveBeenCalled();
  });

  it("saves without a preview when every rule is off", async () => {
    vi.mocked(api.getAutocleanSettings).mockResolvedValue({ value: { ...OFF, agents: { mode: "unused", days: 60 } }, version: 3 });
    show();
    fireEvent.change(await screen.findByLabelText("Agents"), { target: { value: "disabled" } });
    click("Save");
    await waitFor(() => expect(api.saveAutocleanSettings).toHaveBeenCalledTimes(1));
    expect(api.previewAutoclean).not.toHaveBeenCalled();
  });

  it("shows the current rules when somebody else changed them meanwhile", async () => {
    const theirs = { ...OFF, scripts: { mode: "both" as const, days: 30 } };
    vi.mocked(api.getAutocleanSettings).mockResolvedValueOnce({ value: { ...OFF, agents: { mode: "unused", days: 60 } }, version: 3 })
      .mockResolvedValue({ value: theirs, version: 4 });
    vi.mocked(api.saveAutocleanSettings).mockRejectedValueOnce(new ApiError(409, "version"));
    show();
    fireEvent.change(await screen.findByLabelText("Agents"), { target: { value: "disabled" } });
    click("Save");
    expect(await screen.findByText(/Somebody changed the rules meanwhile/)).toBeInTheDocument();
    expect(screen.getByLabelText("Scripts")).toHaveValue("both");
  });

  it("does not take a rule for runs that says nothing or cannot match", async () => {
    show();
    fireEvent.click(await screen.findByLabelText("Delete old runs"));
    expect(screen.getByText("Runs: choose at least one condition.")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Successful"));
    fireEvent.click(screen.getByLabelText("Failed, or finished with errors"));
    expect(screen.getByRole("button", { name: "Preview and save" })).toBeDisabled();
    fireEvent.click(screen.getByLabelText("Any of these holds (OR)"));
    expect(screen.getByRole("button", { name: "Preview and save" })).toBeEnabled();
    expect(screen.getByTestId("run-rule")).toHaveTextContent("succeeded OR failed");
  });

  it("restores from the trash and says when that is refused", async () => {
    vi.mocked(api.restoreFromTrash).mockRejectedValueOnce(new Error("id is taken")).mockResolvedValue();
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Trash (1)" }));
    fireEvent.click(await screen.findByRole("button", { name: "Restore Old import" }));
    expect(await screen.findByText("id is taken")).toBeInTheDocument();
    click("Restore Old import");
    expect(await screen.findByRole("status")).toHaveTextContent("Old import is back");
    expect(api.restoreFromTrash).toHaveBeenLastCalledWith("t1");
  });

  it("lists what is never cleaned and takes the mark off", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Never clean" }));
    fireEvent.click(await screen.findByRole("button", { name: "Allow cleaning script norm again" }));
    await waitFor(() => expect(api.setCleanPin).toHaveBeenCalledWith("script", "norm", false));
  });
});

describe("never clean, in an editor", () => {
  const as = (is_super_admin: boolean) =>
    vi.mocked(useCurrentUser).mockReturnValue({ is_super_admin } as CurrentUser);

  it("marks the item at once", async () => {
    as(true);
    show(<NeverCleanToggle kind="script" item={{ id: "other" }} />);
    const box = await screen.findByRole("checkbox", { name: /Never clean/ });
    expect(box).not.toBeChecked();
    fireEvent.click(box);
    await waitFor(() => expect(api.setCleanPin).toHaveBeenCalledWith("script", "other", true));
  });

  it("asks nothing for others than super admins and for built-in items", () => {
    as(false);
    show(<NeverCleanToggle kind="agent" item={{ id: "a" }} />);
    as(true);
    show(<NeverCleanToggle kind="agent" item={{ id: "a", builtin: true }} />);
    expect(api.listCleanPins).not.toHaveBeenCalled();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});

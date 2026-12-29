/** Who may answer the approvals of a workflow or a step, set where it is configured. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, getCurrentUser: vi.fn(), listUsers: vi.fn(async () => []) };
});

import * as api from "@/lib/api";
import type { CurrentUser } from "@/lib/api";
import { resetCurrentUserCache } from "./Visibility";
import { StepApproversField, WorkflowApproversField } from "./ApproversField";
import { apiWorkflowToEditable, editableToApiPayload } from "./WorkflowEditor";

const ME = { sub: "u", name: "U", is_admin: false, auth_enabled: true, approvals: "all" } as CurrentUser;
const show = (ui: React.ReactNode, me: CurrentUser = ME) => {
  vi.mocked(api.getCurrentUser).mockResolvedValue(me);
  render(ui);
};
beforeEach(() => { vi.clearAllMocks(); resetCurrentUserCache(); });

describe("the approvers field", () => {
  it("adds people by email once, and removes them", async () => {
    const onChange = vi.fn();
    show(<WorkflowApproversField value={["ann@example.com"]} onChange={onChange} />);
    const input = await screen.findByLabelText("Add to approvers");
    fireEvent.change(input, { target: { value: "Ann@example.com, bob@example.com" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).toHaveBeenLastCalledWith(["ann@example.com", "bob@example.com"]);
    fireEvent.click(screen.getByRole("button", { name: "Remove ann@example.com" }));
    expect(onChange).toHaveBeenLastCalledWith([]);
    // Only admins may read the list of users.
    expect(api.listUsers).not.toHaveBeenCalled();
  });

  it("takes an emptied step field out of the step", async () => {
    const onChange = vi.fn();
    show(<StepApproversField value={["ann@example.com"]} onChange={onChange} main />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove ann@example.com" }));
    expect(onChange).toHaveBeenCalledWith(undefined);
  });

  it("is not there on a backend without approvers", async () => {
    show(<><WorkflowApproversField value={undefined} onChange={vi.fn()} /><p>loaded</p></>, { ...ME, approvals: undefined });
    await waitFor(() => expect(api.getCurrentUser).toHaveBeenCalled());
    await screen.findByText("loaded");
    expect(screen.queryByText("Approvers")).toBeNull();
  });
});

describe("approvers in the payload", () => {
  const stored = {
    id: "w", name: "W", description: "", approvers: ["ann@example.com"],
    steps: [{ id: "ok", type: "human_approval", name: "OK?", approvers: ["bob@example.com"], next: "END" }],
  } as never;

  it("come back as they were loaded", () => {
    const payload = editableToApiPayload(apiWorkflowToEditable(stored));
    expect(payload.approvers).toEqual(["ann@example.com"]);
    expect((payload.steps as Array<Record<string, unknown>>)[0].approvers).toEqual(["bob@example.com"]);
  });

  it("are cleared by an empty list, and not mentioned when never set", () => {
    const wf = apiWorkflowToEditable(stored);
    expect(editableToApiPayload({ ...wf, approvers: [] }).approvers).toEqual([]);
    const { approvers: _none, ...without } = stored as Record<string, unknown>;
    expect(editableToApiPayload(apiWorkflowToEditable(without as never))).not.toHaveProperty("approvers");
  });
});

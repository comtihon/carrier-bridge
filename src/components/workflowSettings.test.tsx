import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { useState } from "react";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    listAgents: vi.fn(async () => []),
    listDatasources: vi.fn(async () => []),
    listEvents: vi.fn(async () => []),
    fetchStepTypes: vi.fn(async () => []),
  };
});
vi.mock("@/hooks/useLlmProviders", () => ({
  useLlmProviders: () => ({ providers: [], defaultProvider: null, getDefaultModel: () => undefined, isLoading: false, error: null }),
}));

import type { EditableWorkflowDefinition } from "@/lib/types";
import { newWorkflowDraft } from "./dynamic/dynamicWorkflow";
import { WorkflowEditor } from "./WorkflowEditor";

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
beforeEach(() => vi.clearAllMocks());

/** Like the Dashboard: what was saved becomes the open workflow. */
function Host({ start, saved }: { start: EditableWorkflowDefinition; saved: (wf: EditableWorkflowDefinition) => void }) {
  const [workflow, setWorkflow] = useState(start);
  return <WorkflowEditor workflow={workflow} onSave={(wf) => { saved(wf); setWorkflow({ ...wf, isNew: false }); }} />;
}

const type = (name: string) => screen.getByRole("radio", { name });

describe("a new workflow", () => {
  it("starts on the settings page and saves an auto-workflow with what was set there", async () => {
    const saved = vi.fn();
    render(<Host start={newWorkflowDraft("w1")} saved={saved} />);
    expect(type("Manual")).toBeChecked();

    fireEvent.click(type("Auto"));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Triage" } });
    fireEvent.change(screen.getByLabelText(/^ID/), { target: { value: "My Triage" } });
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Sorts" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue to agents" }));

    expect(saved).not.toHaveBeenCalled();
    expect(await screen.findByLabelText("Automation mode")).toBeInTheDocument();
    // The type is fixed from here on.
    expect(type("Auto")).toBeChecked();
    expect(type("Manual")).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const wf = saved.mock.calls[0][0] as EditableWorkflowDefinition;
    expect(wf).toMatchObject({ id: "my-triage", name: "Triage", description: "Sorts", isNew: true });
    expect(wf.nodes.map((n) => n.type)).toEqual(["dynamic"]);
    expect(wf.setup).toBeUndefined();
    // Saving does not lead back to the first page.
    await waitFor(() => expect(screen.getByLabelText("Automation mode")).toBeInTheDocument());
  });

  it("opens an empty canvas for a manual one, with the settings a click away", async () => {
    const saved = vi.fn();
    const writeText = vi.fn(async () => {});
    Object.assign(navigator, { clipboard: { writeText } });
    render(<Host start={newWorkflowDraft("w1")} saved={saved} />);
    fireEvent.click(screen.getByRole("button", { name: "Continue to canvas" }));

    expect(screen.queryByRole("radio", { name: "Manual" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(type("Manual")).toBeChecked();
    expect(type("Auto")).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Copy workflow ID" }));
    expect(writeText).toHaveBeenCalledWith("w1");
    fireEvent.click(screen.getByRole("checkbox", { name: /^Use storage/ }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Renamed" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(saved).toHaveBeenCalledWith(expect.objectContaining({ id: "w1", name: "Renamed", use_storage: true, nodes: [] }));
    // Stored now: the id is fixed too.
    expect(screen.getByLabelText(/^ID/)).toHaveAttribute("readonly");
  });

  it("asks for a name and an id", () => {
    render(<Host start={newWorkflowDraft("w1")} saved={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: " " } });
    expect(screen.getByRole("button", { name: "Continue to canvas" })).toBeDisabled();
  });
});

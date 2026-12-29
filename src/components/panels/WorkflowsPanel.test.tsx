import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { WorkflowsPanel, type WorkflowsPanelProps } from "./WorkflowsPanel";
import type { WorkflowDefinition } from "@/lib/types";

const wf = (id: string, extra: Partial<WorkflowDefinition> = {}): WorkflowDefinition =>
  ({ id, name: `Name ${id}`, description: "", steps: [], ...extra });

const LIST = [
  wf("priv", { visibility: "private" }),
  wf("auto", { visibility: "public", steps: [{ id: "o", type: "dynamic" }] as never }),
  wf("ours", { visibility: "team", team_id: "t1", team_name: "Alpha" }),
  wf("pack", { integration: "gbrain", managed_by: "integration:gbrain", visibility: "private" }),
];

function renderPanel(props: Partial<WorkflowsPanelProps> = {}) {
  const all: WorkflowsPanelProps = {
    workflows: LIST, loading: false, selectedId: null, openingId: null, hiddenIds: new Set(),
    onClose: vi.fn(), onNew: vi.fn(), onNewAuto: vi.fn(), onOpen: vi.fn(), onDelete: vi.fn(),
    onToggleHidden: vi.fn(), onToggleEnabled: vi.fn(), onDuplicate: vi.fn(), ...props,
  };
  render(<WorkflowsPanel {...all} />);
  return all;
}

beforeEach(() => localStorage.clear());

describe("WorkflowsPanel", () => {
  it("groups by team, private last, and remembers the choice", () => {
    renderPanel();
    expect(screen.queryByRole("region", { name: "Alpha" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Group workflows by team" }));
    expect(screen.getAllByRole("region").map((r) => r.getAttribute("aria-label"))).toEqual(["Alpha", "Public", "Private"]);
    expect(within(screen.getByRole("region", { name: "Private" })).getByText("Name priv")).toBeInTheDocument();
    // An integration's pack keeps its own stack.
    expect(screen.getByTestId("workflow-stack-gbrain")).toBeInTheDocument();
    expect(localStorage.getItem("carrier-bridge.workflows.groupByTeam")).toBe("true");
  });

  it("tells auto-workflows from manual ones in words", () => {
    renderPanel({ workflows: LIST.slice(0, 2) });
    expect(screen.getAllByTestId("workflow-kind").map((k) => k.textContent)).toEqual(["Manual", "Auto"]);
  });

  it("shows who sees a workflow, and a spinner while it opens", () => {
    renderPanel({ workflows: LIST.slice(0, 3) });
    expect(screen.getByRole("img", { name: "Private" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Public" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Team: Alpha" })).toBeInTheDocument();
  });

  it("replaces the icon by the spinner of the workflow being opened only", () => {
    renderPanel({ workflows: LIST.slice(0, 3), openingId: "ours", selectedId: "priv" });
    expect(screen.queryByRole("img", { name: "Team: Alpha" })).toBeNull();
    expect(screen.getByRole("img", { name: "Private" })).toBeInTheDocument();
  });

  it("offers both kinds of new workflow, without the word dynamic", () => {
    const { onNew, onNewAuto } = renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "New manual workflow" }));
    fireEvent.click(screen.getByRole("button", { name: "New auto-workflow" }));
    expect(onNew).toHaveBeenCalledTimes(1);
    expect(onNewAuto).toHaveBeenCalledTimes(1);
    expect(document.body.innerHTML).not.toMatch(/dynamic/i);
  });
});

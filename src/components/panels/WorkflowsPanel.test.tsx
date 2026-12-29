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
    onClose: vi.fn(), onNew: vi.fn(), onOpen: vi.fn(), onDelete: vi.fn(),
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

  it("has one New button, and does not say dynamic", () => {
    const { onNew } = renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "New" }));
    expect(onNew).toHaveBeenCalledTimes(1);
    expect(document.body.innerHTML).not.toMatch(/dynamic/i);
  });

  const names = (within_: HTMLElement = document.body) =>
    within(within_).getAllByText(/^Name /).map((n) => n.textContent);

  it("puts starred workflows on top, those of an integration too", () => {
    renderPanel({ workflows: LIST.map((w) => ({ ...w, starred: w.id === "ours" || w.id === "pack" })) });
    expect(names()).toEqual(["Name ours", "Name pack", "Name priv", "Name auto"]);
    expect(screen.queryByTestId("workflow-stack-gbrain")).toBeNull();
  });

  it("has a Starred group when grouped, and lists a starred workflow only there", () => {
    localStorage.setItem("carrier-bridge.workflows.groupByTeam", "true");
    renderPanel({ workflows: LIST.map((w) => ({ ...w, starred: w.id === "ours" })) });
    expect(screen.getAllByRole("region").map((r) => r.getAttribute("aria-label"))).toEqual(["Starred", "Public", "Private"]);
    expect(names(screen.getByRole("region", { name: "Starred" }))).toEqual(["Name ours"]);
  });

  it("stars from the card without opening it, right before the eye", () => {
    const onToggleStar = vi.fn();
    const { onOpen } = renderPanel({ workflows: [wf("a", { starred: false })], onToggleStar });
    const star = screen.getByRole("button", { name: "Star Name a" });
    expect(star).toHaveAttribute("aria-pressed", "false");
    expect(star.nextElementSibling).toBe(screen.getByRole("button", { name: /^Hide/ }));
    fireEvent.click(star);
    expect(onToggleStar).toHaveBeenCalledWith("a");
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("has no star on a backend that knows none", () => {
    renderPanel({ onToggleStar: vi.fn() });
    expect(screen.queryByRole("button", { name: /^Star / })).toBeNull();
  });
});

import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { IntegrationWorkflowStack, workflowStackKey } from "./IntegrationWorkflowStack";
import type { WorkflowDefinition } from "@/lib/types";

const make = (id: string, enabled = true): WorkflowDefinition => ({
  id, name: `gbrain: ${id}`, description: "", steps: [], integration: "gbrain",
  managed_by: "integration:gbrain", enabled,
});

const group = {
  integration: "gbrain",
  label: "gbrain",
  workflows: [make("embed"), make("dream", false), make("sync"), make("lint")],
};

const renderStack = (selectedId: string | null = null) =>
  render(<IntegrationWorkflowStack group={group} selectedId={selectedId}
    renderWorkflow={(wf) => <p>card {wf.id}</p>} />);

beforeEach(() => window.localStorage.clear());

describe("IntegrationWorkflowStack", () => {
  it("starts folded with the count, the enabled/disabled split and a preview", () => {
    renderStack();
    const toggle = screen.getByRole("button", { name: "Unfold gbrain workflows: 4 workflows" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByTestId("workflow-stack-counts")).toHaveTextContent("3 enabled");
    expect(screen.getByTestId("workflow-stack-counts")).toHaveTextContent("1 disabled");
    expect(screen.getByText(/gbrain: embed, gbrain: dream, gbrain: sync \+1 more/)).toBeInTheDocument();
    expect(screen.queryByText("card embed")).toBeNull();
  });

  it("unfolds to list every workflow and remembers it", () => {
    renderStack();
    fireEvent.click(screen.getByRole("button", { name: /Unfold gbrain workflows/ }));
    const items = screen.getByTestId("workflow-stack-items-gbrain");
    expect(within(items).getAllByText(/^card /)).toHaveLength(4);
    expect(window.localStorage.getItem(workflowStackKey("gbrain"))).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: /Fold gbrain workflows/ }));
    expect(screen.queryByTestId("workflow-stack-items-gbrain")).toBeNull();
    expect(window.localStorage.getItem(workflowStackKey("gbrain"))).toBe("false");
  });

  it("opens unfolded when it was left unfolded", () => {
    window.localStorage.setItem(workflowStackKey("gbrain"), "true");
    renderStack();
    expect(screen.getByTestId("workflow-stack-items-gbrain")).toBeInTheDocument();
  });
});

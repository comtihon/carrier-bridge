import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { CanvasMap, matchingNodes, type MapNode } from "./CanvasMap";

vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });

const node = (id: string, searchText?: string): MapNode => ({
  id, searchText, x: 0, y: 0, width: 100, height: 40, content: <button type="button">{id}</button>,
});
const nodes = [node("heading"), node("orders", "Orders CRM"), node("invoices", "Invoices CRM"), node("events", "Events warehouse")];

describe("canvas map", () => {
  it("finds nodes that have every word, never a heading", () => {
    expect(matchingNodes(nodes, "crm")).toEqual(["orders", "invoices"]);
    expect(matchingNodes(nodes, " CRM inv ")).toEqual(["invoices"]);
    expect(matchingNodes(nodes, "heading")).toEqual([]);
    expect(matchingNodes(nodes, "  ")).toEqual([]);
  });

  it("shows its nodes and walks through the matches", () => {
    render(<CanvasMap label="Map of sources" nodes={nodes} edges={[{ from: "heading", to: "orders" }]} view={null} onViewChange={() => {}} search="Find a source" />);
    expect(screen.getByRole("region", { name: "Map of sources" })).toBeInTheDocument();
    expect(screen.getByText("orders")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox", { name: "Find a source" }), { target: { value: "crm" } });
    expect(screen.getByRole("status")).toHaveTextContent("1 of 2");
    fireEvent.click(screen.getByRole("button", { name: "Next match" }));
    expect(screen.getByRole("status")).toHaveTextContent("2 of 2");
    fireEvent.click(screen.getByRole("button", { name: "Next match" }));
    expect(screen.getByRole("status")).toHaveTextContent("1 of 2");
    fireEvent.change(screen.getByRole("searchbox", { name: "Find a source" }), { target: { value: "nothing" } });
    expect(screen.getByRole("status")).toHaveTextContent("none");
  });
});

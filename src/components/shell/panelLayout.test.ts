import { describe, expect, it } from "vitest";
import {
  MIN_PANEL_WIDTH, activatePanelIn, activePanel, availableWidth, closePanelIn, fillingPanel, fitPanels, maxPanelWidth,
  openPanelIn, resizePanel, togglePinIn, type DockState,
} from "./panelLayout";

const total = (w: Record<string, number>) => Object.values(w).reduce((a, b) => a + b, 0);

describe("open and pinned panels", () => {
  const runs: DockState = { open: ["runs"], pinned: [] };

  it("replaces the unpinned panel when another is opened", () => {
    expect(openPanelIn(runs, "agents")).toEqual({ open: ["agents"], pinned: [] });
  });

  it("keeps pinned panels open", () => {
    const pinned = togglePinIn(runs, "runs");
    const both = openPanelIn(pinned, "agents");
    expect(both).toEqual({ open: ["runs", "agents"], pinned: ["runs"] });
    expect(openPanelIn(both, "events").open).toEqual(["runs", "events"]);
  });

  it("closes the panel being unpinned when another unpinned one is open", () => {
    const both: DockState = { open: ["runs", "agents"], pinned: ["runs"] };
    expect(togglePinIn(both, "runs")).toEqual({ open: ["agents"], pinned: [] });
    expect(togglePinIn({ open: ["runs"], pinned: ["runs"] }, "runs")).toEqual(runs);
  });

  it("forgets the pin of a closed panel, and falls back to the panel used before", () => {
    const state: DockState = { open: ["runs", "agents"], pinned: ["runs", "agents"] };
    const closed = closePanelIn(state, "agents");
    expect(closed).toEqual({ open: ["runs"], pinned: ["runs"] });
    expect(activePanel(closed)).toBe("runs");
    expect(activePanel(closePanelIn(closed, "runs"))).toBeNull();
    expect(activePanel(activatePanelIn(state, "runs"))).toBe("runs");
  });
});

describe("panel widths", () => {
  it("grows into the main area first and leaves the others alone", () => {
    expect(resizePanel({ a: 256, b: 256 }, "a", 400, 1000)).toEqual({ a: 400, b: 256 });
  });

  it("shrinks the others once the screen is full, never below the minimum", () => {
    const grown = resizePanel({ a: 256, b: 300, c: 400 }, "a", 500, 1000);
    expect(grown.a).toBe(500);
    expect(total(grown)).toBeLessThanOrEqual(1000);
    expect(grown.b).toBeLessThan(300);
    const max = resizePanel({ a: 256, b: 300, c: 400 }, "a", 5000, 1000);
    expect(max).toEqual({ a: 600, b: MIN_PANEL_WIDTH, c: MIN_PANEL_WIDTH });
    expect(maxPanelWidth(3, 1000)).toBe(600);
  });

  it("has a minimum width", () => {
    expect(resizePanel({ a: 256 }, "a", 10, 1000)).toEqual({ a: MIN_PANEL_WIDTH });
  });

  it("fits stored widths into a smaller screen", () => {
    const widths = { a: 600, b: 400 };
    expect(fitPanels(widths, 1200)).toBe(widths);
    expect(total(fitPanels(widths, 700))).toBeLessThanOrEqual(700);
    expect(fitPanels(widths, 100)).toEqual({ a: MIN_PANEL_WIDTH, b: MIN_PANEL_WIDTH });
    expect(availableWidth(100)).toBe(0);
  });
});

describe("the panel that fills the main area", () => {
  const wide = new Set(["library"]);

  it("is a wide one, used last, with nothing open", () => {
    expect(fillingPanel("library", true, wide)).toBe("library");
    expect(fillingPanel("library", false, wide)).toBeNull();
    expect(fillingPanel("runs", true, wide)).toBeNull();
    expect(fillingPanel(null, true, wide)).toBeNull();
  });
});

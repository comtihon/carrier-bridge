import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { OutcomeChart } from "./OutcomeChart";
import { PeriodPicker } from "./PeriodPicker";
import { RankedBars } from "./RankedBars";
import { SinceNote, StatsFrame } from "./StatsFrame";
import { formatCount, formatMegabytes, formatRate, formatSeconds } from "@/lib/statistics";

describe("numbers", () => {
  it("are short, and never turn something into nothing", () => {
    expect([formatCount(0), formatCount(1284), formatCount(12_900), formatCount(4_200_000)]).toEqual(["0", "1,284", "12.9K", "4.2M"]);
    expect([0, 20, 2_500_000, 1_234_000_000].map(formatMegabytes)).toEqual(["0 MB", "<0.1 MB", "2.5 MB", "1,234 MB"]);
    expect([0, 0.001, 0.238, 3.46, 120].map(formatRate)).toEqual(["0", "<0.01", "0.24", "3.5", "120"]);
    expect([42, 180, 3900].map(formatSeconds)).toEqual(["42 s", "3 min", "1 h 5 min"]);
  });
});

describe("period picker", () => {
  it("says which period is chosen and reports a change", () => {
    const onChange = vi.fn();
    render(<PeriodPicker value="7d" onChange={onChange} />);
    expect(screen.getByRole("button", { name: "7d" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "30d" }));
    expect(onChange).toHaveBeenCalledWith("30d");
  });
});

describe("ranked bars", () => {
  const items = Array.from({ length: 12 }, (_, i) => ({ id: `a${i}`, label: `Agent ${i}`, value: 12 - i, text: `${12 - i}K` }));

  it("shows the first ten with their numbers, then all of them", () => {
    render(<RankedBars title="Tokens per agent" items={items} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(10);
    expect(within(screen.getAllByRole("listitem")[0]).getByText("12K")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show all 12" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(12);
  });

  it("opens an item from its name", () => {
    const onOpen = vi.fn();
    render(<RankedBars title="Tokens" items={[{ ...items[0], onOpen }]} />);
    fireEvent.click(screen.getByRole("button", { name: "Agent 0" }));
    expect(onOpen).toHaveBeenCalled();
  });

  it("says so when there is nothing", () => {
    render(<RankedBars title="Tokens" items={[]} empty="No agent worked." />);
    expect(screen.getByText("No agent worked.")).toBeInTheDocument();
  });
});

describe("outcome chart", () => {
  const series = [
    { at: "2026-01-01T00:00:00Z", succeeded: 3, failed: 1, other: 0 },
    { at: "2026-01-02T00:00:00Z", succeeded: 5, failed: 0, other: 2 },
  ];

  it("reads one column at a time with the arrow keys", () => {
    render(<OutcomeChart title="Runs over time" series={series} bucket="day" />);
    const plot = screen.getByRole("group", { name: /8 succeeded, 1 failed/ });
    fireEvent.keyDown(plot, { key: "ArrowRight" });
    expect(screen.getByTestId("outcome-readout")).toHaveTextContent("1 Jan: 3 succeeded, 1 failed");
    fireEvent.keyDown(plot, { key: "ArrowRight" });
    expect(screen.getByTestId("outcome-readout")).toHaveTextContent("2 Jan: 5 succeeded, 0 failed, 2 cancelled or rejected");
  });

  it("has the same numbers as a table", () => {
    render(<OutcomeChart title="Runs over time" series={series} bucket="day" />);
    fireEvent.click(screen.getByRole("button", { name: "Show table" }));
    expect(screen.getByRole("row", { name: "2 Jan 5 0 2" })).toBeInTheDocument();
  });

  it("does not draw an empty plot", () => {
    render(<OutcomeChart title="Runs" series={[{ ...series[0], succeeded: 0, failed: 0 }]} bucket="day" />);
    expect(screen.getByText("No runs ended in this period.")).toBeInTheDocument();
  });
});

describe("since note", () => {
  it("appears only when recording began after the period did", () => {
    const { rerender, container } = render(<SinceNote head={{ from: "2026-01-01T00:00:00Z", recorded_since: "2025-12-01T00:00:00Z" }} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<SinceNote head={{ from: "2026-01-01T00:00:00Z", recorded_since: null }} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<SinceNote head={{ from: "2026-01-01T00:00:00Z", recorded_since: "2026-01-05T12:00:00Z" }} />);
    expect(screen.getByText(/Statistics since 5 Jan 2026/)).toBeInTheDocument();
  });

  it("sits in the frame next to the panel's name", () => {
    render(<StatsFrame panel="agents" period="7d" onPeriod={() => {}} error="No access"><p>content</p></StatsFrame>);
    expect(screen.getByRole("heading", { name: "Agents" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("No access");
    expect(screen.getByText("content")).toBeInTheDocument();
  });
});

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    listTeams: vi.fn(async () => [{ id: "t-alpha", name: "Alpha", members: [] }]),
    listUsers: vi.fn(async () => []),
  };
});

import type { CurrentUser } from "@/lib/api";
import { DockRail, type PanelId } from "./panels/dock";
import { AdminView } from "./admin/AdminView";
import { AdminDockButton } from "./admin/AdminDockButton";
import { TeamsPanel } from "./panels/TeamsPanel";
import { isShowing, toggledCenter } from "@/lib/centerToggle";

const SUPER: CurrentUser = { sub: "u-root", name: "Root", is_admin: true, is_super_admin: true, auth_enabled: true, team: null };

function rail(hidden?: Set<PanelId>) {
  render(
    <DockRail open={new Set<PanelId>(["runs"])} onToggle={() => {}} hidden={hidden}
      footer={<span>service-icons</span>}
      end={<button>Administration</button>} />,
  );
}

describe("the dock rail", () => {
  beforeEach(() => vi.clearAllMocks());

  it("keeps the work at the top and runtimes, concurrency, services, teams and admin at the bottom", () => {
    rail();
    const top = screen.getByTestId("rail-top");
    const bottom = screen.getByTestId("rail-bottom");
    expect(within(top).getByRole("button", { name: "Close Runs" })).toBeInTheDocument();
    expect(within(top).getByRole("button", { name: "Open Workflows" })).toBeInTheDocument();
    expect(within(top).queryByRole("button", { name: "Open Runtimes" })).toBeNull();
    const names = within(bottom).getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent);
    expect(names).toEqual(["Open Runtimes", "Open Concurrency", "Open Teams", "Administration"]);
    // The service icons sit between Concurrency and Teams.
    const html = bottom.innerHTML;
    expect(html.indexOf("Open Concurrency")).toBeLessThan(html.indexOf("service-icons"));
    expect(html.indexOf("service-icons")).toBeLessThan(html.indexOf("Open Teams"));
  });

  it("hides Teams from people who manage no team, and keeps Runtimes for everyone", () => {
    rail(new Set<PanelId>(["teams"]));
    expect(screen.queryByRole("button", { name: "Open Teams" })).toBeNull();
    expect(screen.getByRole("button", { name: "Open Runtimes" })).toBeInTheDocument();
  });
});

describe("toggling a centre view from the rail", () => {
  it("closes the view when its icon is clicked again, and switches tabs otherwise", () => {
    expect(toggledCenter("admin", "admin", "gbrain", "gbrain")).toBeNull();
    expect(toggledCenter("admin", "admin", "gbrain", "integrations")).toBe("admin");
    expect(toggledCenter(null, "admin", "integrations", "users")).toBe("admin");
    expect(toggledCenter("brains", "brains")).toBeNull();
    expect(toggledCenter("run", "brains")).toBe("brains");
    expect(isShowing("admin", "admin", "gbrain", "users")).toBe(false);
  });

  it("titles the Administration button as a close action while it is open", () => {
    const onOpen = vi.fn();
    const { rerender } = render(<AdminDockButton me={SUPER} active={false} onOpen={onOpen} />);
    expect(screen.getByRole("button", { name: "Administration" })).toHaveAttribute("title", "Administration");
    rerender(<AdminDockButton me={SUPER} active onOpen={onOpen} />);
    const btn = screen.getByRole("button", { name: "Administration" });
    expect(btn).toHaveAttribute("title", "Close administration");
    expect(btn).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(btn);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});

describe("teams in Administration", () => {
  it("has a Teams tab where a super admin creates teams", async () => {
    const onTabChange = vi.fn();
    const { rerender } = render(<AdminView me={SUPER} tab="users" onTabChange={onTabChange} onClose={() => {}} />);
    fireEvent.click(screen.getByRole("tab", { name: "Teams" }));
    expect(onTabChange).toHaveBeenCalledWith("teams");
    rerender(<AdminView me={SUPER} tab="teams" onTabChange={onTabChange} onClose={() => {}} />);
    expect(await screen.findByText("Alpha")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /New team/ })).toBeInTheDocument();
  });

  it("wraps the panel's shortcut row instead of clipping it", async () => {
    render(<TeamsPanel me={SUPER} onClose={() => {}} onOpenAdmin={() => {}} />);
    const gbrain = await screen.findByRole("button", { name: /gbrain/ });
    expect(gbrain.parentElement).toHaveClass("flex-wrap");
    expect(screen.getByRole("button", { name: /Manage in Administration/ })).toBeInTheDocument();
  });
});

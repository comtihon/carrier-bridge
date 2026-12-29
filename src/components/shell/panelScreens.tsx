"use client";

import { CopilotScreen } from "../chat/CopilotScreen";
import { ConcurrencyScreen } from "../concurrency/ConcurrencyScreen";
import type { PanelId } from "../panels/dock";
import { AgentsScreen } from "../screens/AgentsScreen";
import { ApprovalsScreen } from "../screens/ApprovalsScreen";
import { DatasourcesScreen } from "../screens/DatasourcesScreen";
import { EventsScreen } from "../screens/EventsScreen";
import { RunsScreen } from "../screens/RunsScreen";
import { RuntimesScreen } from "../screens/RuntimesScreen";
import { TeamScreen } from "../screens/TeamScreen";
import { WorkflowsScreen } from "../screens/WorkflowsScreen";
import { EmptyPanelScreen, type PanelScreenProps } from "./EmptyPanelScreen";

// In a file of their own, so that a screen can fall back to the empty state.
export { EmptyPanelScreen, type PanelScreenProps };

/**
 * The main screen of each panel: what the main area shows while nothing is
 * open in it. Add yours here, one line per panel, with the component in its
 * own file; a panel without one gets the short empty state (`EmptyPanelScreen`).
 */
export const PANEL_SCREENS: Partial<Record<PanelId, React.ComponentType<PanelScreenProps>>> = {
  copilot: CopilotScreen,
  runs: RunsScreen,
  approvals: ApprovalsScreen,
  workflows: WorkflowsScreen,
  agents: AgentsScreen,
  datasources: DatasourcesScreen,
  events: EventsScreen,
  runners: RuntimesScreen,
  teams: TeamScreen,
  concurrency: ConcurrencyScreen,
};

/** The main area while nothing is open in it. */
export function PanelScreen({ panel }: { panel: PanelId | null }) {
  if (!panel) {
    return (
      <div className="flex-1 flex items-center justify-center px-8 text-center">
        <p className="text-xs text-slate-500">Open a panel on the left to start.</p>
      </div>
    );
  }
  const Screen = PANEL_SCREENS[panel] ?? EmptyPanelScreen;
  return (
    <div className="flex-1 min-h-0 flex flex-col" data-testid={`screen-${panel}`}>
      <Screen key={panel} panel={panel} />
    </div>
  );
}

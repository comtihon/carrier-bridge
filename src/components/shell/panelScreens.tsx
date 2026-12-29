"use client";

import { Plus } from "lucide-react";
import { clsx } from "clsx";
import { ConcurrencyScreen } from "../concurrency/ConcurrencyScreen";
import { PANEL_META, type PanelId } from "../panels/dock";
import { useShellNav, type NewKind } from "./nav";

export interface PanelScreenProps {
  panel: PanelId;
}

/**
 * The main screen of each panel: what the main area shows while nothing is
 * open in it. Add yours here, one line per panel, with the component in its
 * own file; a panel without one gets the short empty state below.
 */
export const PANEL_SCREENS: Partial<Record<PanelId, React.ComponentType<PanelScreenProps>>> = {
  concurrency: ConcurrencyScreen,
};

const EMPTY_STATES: Record<PanelId, { text: string; actions?: { kind: NewKind; label: string }[] }> = {
  copilot: { text: "Ask Copilot to start a workflow or to check on one. Runs it starts open here." },
  runs: {
    text: "Pick a run to see its steps, output and approvals.",
    actions: [{ kind: "run", label: "New run" }],
  },
  approvals: { text: "Pick a request to see what it wants to do, then approve or reject it." },
  workflows: {
    text: "Pick a workflow to edit it. In a manual workflow you draw the steps; in an auto-workflow agents are chosen for every run.",
    actions: [{ kind: "workflow", label: "New workflow" }],
  },
  agents: {
    text: "Pick an agent to change its prompt, model, tools and where it runs.",
    actions: [{ kind: "agent", label: "New agent" }],
  },
  runners: { text: "The machines and pools agents run on. Connect a machine from the panel, or pick an agent on one to configure it." },
  pools: { text: "Pools share work between several machines." },
  concurrency: { text: "Who holds a slot and who waits for one. Pick a run or a workflow in the panel to open it." },
  datasources: {
    text: "Pick a datasource to change its connection and operations.",
    actions: [{ kind: "datasource", label: "New datasource" }],
  },
  events: {
    text: "Pick an event to see its topic and schema. Workflows with a matching trigger start when it arrives.",
    actions: [{ kind: "event", label: "New event" }],
  },
  library: {
    text: "Pick a script to read or edit it. Workflows use library scripts in their Python steps.",
    actions: [{ kind: "script", label: "New script" }],
  },
  teams: { text: "Pick a team in the panel to manage its members." },
};

/** What a panel without a main screen of its own shows. */
export function EmptyPanelScreen({ panel }: PanelScreenProps) {
  const nav = useShellNav();
  const { label, icon: Icon, accent } = PANEL_META[panel];
  const { text, actions = [] } = EMPTY_STATES[panel];
  return (
    <div className="flex-1 flex flex-col items-center justify-center gap-4 px-8 text-center">
      <Icon className={clsx("w-8 h-8", accent)} />
      <div className="space-y-1">
        <h2 className="text-sm font-semibold text-slate-200">{label}</h2>
        <p className="text-xs text-slate-500 max-w-sm leading-relaxed">{text}</p>
      </div>
      {actions.length > 0 && (
        <div className="flex flex-wrap justify-center gap-2">
          {actions.map(({ kind, label: name }) => (
            <button key={kind} type="button" onClick={() => nav.newItem(kind)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-800/60 hover:bg-slate-800 text-xs font-semibold text-slate-200 transition-colors">
              <Plus className="w-3.5 h-3.5" />{name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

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

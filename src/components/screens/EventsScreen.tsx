"use client";

import { useMemo } from "react";
import useSWR from "swr";
import { Bot, Radio, Workflow } from "lucide-react";
import { clsx } from "clsx";
import { usePanelStatistics } from "@/hooks/useStatistics";
import { fetchWorkflows } from "@/lib/api";
import { layoutTree } from "@/lib/mapLayout";
import { formatCount, formatRate } from "@/lib/statistics";
import type { EventStat, EventStats } from "@/lib/statisticsApi";
import { CanvasMap, type MapEdge, type MapNode, type MapView } from "../canvasMap/CanvasMap";
import type { PanelScreenProps } from "../shell/EmptyPanelScreen";
import { useScreenState, useShellNav } from "../shell/nav";
import { StatTiles } from "../stats/StatTiles";
import { StatsScreen } from "./StatsScreen";

const EVENT = { x: 0, width: 270, height: 76 };
const WORKFLOW = { x: 390, width: 250, height: 48 };
const AGENT = { x: 760, width: 200, height: 40 };
/** Between two boxes of a column. */
const GAP = 16;

const COLUMNS = [{ ...EVENT, title: "Events" }, { ...WORKFLOW, title: "Workflows" }, { ...AGENT, title: "Agents" }];

/** The ten most used events, the workflows they start and the agents those use. */
export function EventsScreen({ panel }: PanelScreenProps) {
  const stats = usePanelStatistics<EventStats>(panel, "events?top=10");
  return (
    <StatsScreen panel={panel} stats={stats} fill>
      {(data) => (
        <>
          <div className="shrink-0 px-6 py-3">
            <StatTiles tiles={[
              { label: "Received", value: formatCount(data.totals.received) },
              { label: "Per hour, on average", value: formatRate(data.totals.per_hour) },
              { label: "In the last hour", value: formatCount(data.totals.last_hour) },
            ]} />
          </div>
          {data.events.length === 0
            ? <p className="px-6 text-xs text-slate-500">No event yet.</p>
            : <EventTree data={data} />}
        </>
      )}
    </StatsScreen>
  );
}

function EventTree({ data }: { data: EventStats }) {
  const { openItem } = useShellNav();
  const [view, setView] = useScreenState<MapView | null>("events.view", null);
  // The statistics do not say which workflows are switched off.
  const { data: workflowList } = useSWR("/workflows", () => fetchWorkflows(), { revalidateOnFocus: false });

  const { nodes, edges } = useMemo(() => {
    const disabled = new Set(workflowList?.filter((w) => w.enabled === false).map((w) => w.id));
    const known = { workflows: new Set(data.workflows.map((w) => w.id)), agents: new Set(data.agents.map((a) => a.id)) };
    const next = new Map<string, string[]>([
      ...data.events.map((e) => [`event ${e.id}`, e.workflows.filter((id) => known.workflows.has(id)).map((id) => `workflow ${id}`)] as const),
      ...data.workflows.map((w) => [`workflow ${w.id}`, w.agents.filter((id) => known.agents.has(id)).map((id) => `agent ${id}`)] as const),
    ]);
    const heightOf = (id: string) => (id.startsWith("event ") ? EVENT : id.startsWith("workflow ") ? WORKFLOW : AGENT).height + GAP;
    const centres = layoutTree(data.events.map((e) => `event ${e.id}`), (id) => next.get(id) ?? [], heightOf);
    const at = (id: string, box: { x: number; width: number; height: number }) =>
      ({ id, x: box.x, y: (centres.get(id) ?? 0) - box.height / 2, width: box.width, height: box.height });

    const headings = COLUMNS.map(({ x, width, title }): MapNode => ({
      id: `column ${title}`, x, y: -36, width, height: 28,
      content: <h3 className="text-sm font-semibold text-slate-400 group-data-far/map:text-2xl">{title}</h3>,
    }));
    const boxes: MapNode[] = [
      ...data.events.map((event) => ({
        ...at(`event ${event.id}`, EVENT), searchText: `${event.name ?? ""} ${event.id} ${event.topic ?? ""}`,
        content: <EventBox event={event} onOpen={event.topic === null ? undefined : () => openItem({ kind: "event", id: event.id })} />,
      })),
      ...data.workflows.filter((w) => centres.has(`workflow ${w.id}`)).map(({ id, name }) => ({
        ...at(`workflow ${id}`, WORKFLOW), searchText: `${name} ${id}`,
        content: <WorkflowBox name={name || id} disabled={disabled.has(id)} onOpen={() => openItem({ kind: "workflow", id })} />,
      })),
      ...data.agents.filter((a) => centres.has(`agent ${a.id}`)).map(({ id, name }) => ({
        ...at(`agent ${id}`, AGENT), searchText: `${name} ${id}`,
        content: <AgentBox name={name || id} onOpen={() => openItem({ kind: "agent", id })} />,
      })),
    ];
    const lines = [...next].flatMap(([from, targets]) => targets.map((to): MapEdge => ({
      from, to, dimmed: disabled.has(from.replace(/^workflow /, "")) || disabled.has(to.replace(/^workflow /, "")),
    })));
    return { nodes: [...headings, ...boxes], edges: lines };
  }, [data, workflowList, openItem]);

  return <CanvasMap label="Events and what they start" search="Find in this tree" nodes={nodes} edges={edges} view={view} onViewChange={setView} />;
}

const boxCls = "flex h-full w-full items-center gap-2 rounded-lg border px-3 text-left text-[13px] transition-colors";

function EventBox({ event, onOpen }: { event: EventStat; onOpen?: () => void }) {
  const connected = event.workflows.length > 0;
  return (
    <button type="button" onClick={onOpen} disabled={!onOpen} title={event.topic ?? undefined}
      className={clsx(boxCls, "bg-slate-900", connected ? "border-indigo-700" : "border-dashed border-slate-600", onOpen && "hover:bg-slate-800")}>
      <Radio aria-hidden className={clsx("h-4 w-4 shrink-0", connected ? "text-indigo-400" : "text-slate-500")} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold text-slate-100">{event.name || event.id}</span>
        <span className="block truncate text-xs text-slate-300">{formatRate(event.per_hour)} per hour · {formatCount(event.last_hour)} in the last hour</span>
        {!connected && (
          <span className="block truncate text-xs text-amber-300">
            {event.started > 0 ? "Starts no workflow you can see" : "Not connected"}
          </span>
        )}
      </span>
    </button>
  );
}

function WorkflowBox({ name, disabled, onOpen }: { name: string; disabled: boolean; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} title={name}
      className={clsx(boxCls, "bg-slate-900 hover:bg-slate-800", disabled ? "border-slate-700 text-slate-500" : "border-violet-700 text-slate-100")}>
      <Workflow aria-hidden className={clsx("h-4 w-4 shrink-0", disabled ? "text-slate-600" : "text-violet-400")} />
      <span className="min-w-0 flex-1 truncate">{name}</span>
      {disabled && <span className="shrink-0 text-[11px]">disabled</span>}
    </button>
  );
}

function AgentBox({ name, onOpen }: { name: string; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} title={name} className={clsx(boxCls, "border-fuchsia-800 bg-slate-900 text-slate-100 hover:bg-slate-800")}>
      <Bot aria-hidden className="h-4 w-4 shrink-0 text-fuchsia-400" />
      <span className="min-w-0 flex-1 truncate">{name}</span>
    </button>
  );
}

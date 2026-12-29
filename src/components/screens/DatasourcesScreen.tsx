"use client";

import { useMemo } from "react";
import { clsx } from "clsx";
import { usePanelStatistics } from "@/hooks/useStatistics";
import { RISK_BADGE_BASE_CLS, RISK_LEVEL_CLS, RISK_LEVEL_GLYPH, type RiskLevel } from "@/lib/datasourceRisk";
import { layoutClusters } from "@/lib/mapLayout";
import { formatCount, formatMegabytes } from "@/lib/statistics";
import { statName, type DatasourceStat, type DatasourceStats } from "@/lib/statisticsApi";
import { CanvasMap, type MapEdge, type MapNode, type MapView } from "../canvasMap/CanvasMap";
import type { PanelScreenProps } from "../shell/EmptyPanelScreen";
import { useScreenState, useShellNav } from "../shell/nav";
import { StatTiles } from "../stats/StatTiles";
import { StatsScreen } from "./StatsScreen";

const SOURCE = { width: 200, height: 64 };
const HEADING = { width: 220, height: 84 };

const RISK_WORDS: Record<RiskLevel, string> = {
  read: "read only", write: "can write", delete: "can delete", unknown: "access unknown",
};

/** Deleted data sources, which only super admins see, belong to no system any more. */
const DELETED = "Deleted";

/** Every datasource the user may see, around the system it belongs to. */
export function DatasourcesScreen({ panel }: PanelScreenProps) {
  const stats = usePanelStatistics<DatasourceStats>(panel, "datasources");
  return (
    <StatsScreen panel={panel} stats={stats} fill>
      {(data) => (
        <>
          <div className="shrink-0 px-6 py-3">
            <StatTiles tiles={[
              { label: "Datasources", value: formatCount(data.datasources.filter((d) => !d.deleted).length), note: `${formatCount(data.clusters.length)} systems` },
              { label: "Read", value: formatMegabytes(data.totals.bytes_in) },
              { label: "Written", value: formatMegabytes(data.totals.bytes_out) },
              { label: "Calls", value: formatCount(data.totals.calls) },
            ]} />
          </div>
          {data.datasources.length === 0
            ? <p className="px-6 text-xs text-slate-500">No datasource yet.</p>
            : <DatasourceMap data={data} />}
        </>
      )}
    </StatsScreen>
  );
}

function DatasourceMap({ data }: { data: DatasourceStats }) {
  const { openItem } = useShellNav();
  const [view, setView] = useScreenState<MapView | null>("datasources.view", null);

  const { nodes, edges } = useMemo(() => {
    const byCluster = new Map<string, DatasourceStat[]>();
    for (const source of data.datasources) {
      const name = source.cluster ?? DELETED;
      byCluster.set(name, [...(byCluster.get(name) ?? []), source]);
    }
    // By name, not by use: another period must not move everything around.
    const names = [...byCluster.keys()].sort((a, b) => a.localeCompare(b));
    const sources = new Map(data.datasources.map((d) => [d.id, d]));
    const layout = layoutClusters(names.map((name) => ({
      id: name,
      items: (byCluster.get(name) ?? []).sort((a, b) => statName(a).localeCompare(statName(b))).map((d) => d.id),
    })), SOURCE, HEADING);

    const headings = layout.headings.map(({ id, x, y }): MapNode => {
      const inside = byCluster.get(id) ?? [];
      const sum = (of: (d: DatasourceStat) => number) => inside.reduce((n, d) => n + of(d), 0);
      return { id: `cluster ${id}`, x, y, ...HEADING,
        content: <ClusterHeading name={id} count={inside.length} bytesIn={sum((d) => d.bytes_in)} bytesOut={sum((d) => d.bytes_out)} /> };
    });
    const boxes = layout.items.flatMap(({ id, x, y }): MapNode[] => {
      const source = sources.get(id);
      return source ? [{ id: `source ${id}`, x, y, ...SOURCE, searchText: `${statName(source)} ${id} ${source.cluster ?? ""}`,
        content: <SourceBox source={source} onOpen={source.deleted ? undefined : () => openItem({ kind: "datasource", id })} /> }] : [];
    });
    const lines = data.datasources.map((d): MapEdge => ({ from: `cluster ${d.cluster ?? DELETED}`, to: `source ${d.id}`, shape: "spoke" }));
    return { nodes: [...headings, ...boxes], edges: lines };
  }, [data, openItem]);

  return (
    <CanvasMap label="Datasources by system" search="Find a datasource" nodes={nodes} edges={edges} view={view} onViewChange={setView}>
      <ul aria-label="Frame colours" className="flex flex-wrap gap-x-3 gap-y-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 font-sans text-[11px] text-slate-400">
        {(["read", "write", "delete", "unknown"] as const).map((level) => (
          <li key={level} className="flex items-center gap-1.5"><RiskGlyph level={level} />{RISK_WORDS[level]}</li>
        ))}
      </ul>
    </CanvasMap>
  );
}

function RiskGlyph({ level }: { level: RiskLevel }) {
  return <span aria-hidden className={clsx(RISK_BADGE_BASE_CLS, RISK_LEVEL_CLS[level])}>{RISK_LEVEL_GLYPH[level]}</span>;
}

function ClusterHeading({ name, count, bytesIn, bytesOut }: { name: string; count: number; bytesIn: number; bytesOut: number }) {
  return (
    <div className="flex h-full flex-col justify-center rounded-2xl border border-slate-600 bg-slate-800 px-3 text-center">
      <h3 title={name} className="truncate text-base font-bold text-white group-data-far/map:text-[26px]">{name}</h3>
      <p className="text-xs text-slate-300 group-data-far/map:hidden">{count === 1 ? "1 datasource" : `${formatCount(count)} datasources`}</p>
      <p className="truncate text-xs text-slate-300 group-data-far/map:text-base">{formatMegabytes(bytesIn)} in · {formatMegabytes(bytesOut)} out</p>
    </div>
  );
}

function SourceBox({ source, onOpen }: { source: DatasourceStat; onOpen?: () => void }) {
  const level = source.risk ?? "unknown";
  const name = statName(source);
  const traffic = `${formatMegabytes(source.bytes_in)} in, ${formatMegabytes(source.bytes_out)} out`;
  return (
    // The risk colours are translucent; the lines behind must not shine through.
    <div className="h-full rounded-lg bg-slate-950">
      <button type="button" onClick={onOpen} disabled={!onOpen}
        aria-label={`${name}: ${RISK_WORDS[level]}, ${traffic}`}
        title={`${name}\n${RISK_WORDS[level]}\n${traffic}\n${formatCount(source.calls)} calls (${formatCount(source.failed)} failed), ${formatCount(source.workflows)} workflows`}
        className={clsx("flex h-full w-full flex-col justify-center gap-1 rounded-lg border-2 px-2.5 text-left enabled:hover:brightness-150", RISK_LEVEL_CLS[level])}>
        <span className="flex w-full items-center gap-1.5">
          <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-slate-100 group-data-far/map:text-[22px]">{name}</span>
          <span className="flex group-data-far/map:hidden"><RiskGlyph level={level} /></span>
        </span>
        <span className="flex w-full justify-between text-xs tabular-nums text-slate-300 group-data-far/map:hidden">
          <span>{formatMegabytes(source.bytes_in)} in</span>
          <span>{formatMegabytes(source.bytes_out)} out</span>
        </span>
      </button>
    </div>
  );
}

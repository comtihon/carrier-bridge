"use client";

import { useStatistics } from "@/hooks/useStatistics";
import { DEFAULT_PERIOD } from "@/lib/statistics";
import type { DatasourceStats } from "@/lib/statisticsApi";
import { dsFieldCls } from "./fieldStyles";

/**
 * The source system a datasource is drawn under on the datasources screen.
 * Hidden where the backend has no such screen, since it would drop the value.
 */
export function DatasourceClusterField({ datasourceId, value, onChange }: {
  /** Undefined for a new one. */
  datasourceId?: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const { data } = useStatistics<DatasourceStats>("datasources", DEFAULT_PERIOD);
  if (!data) return null;
  const stored = data.datasources.find((d) => d.id === datasourceId);
  const detected = stored && !stored.cluster_override ? stored.cluster : null;
  return (
    <div className="space-y-1.5">
      <label htmlFor="datasource-cluster" className="text-xs font-medium text-slate-400">System</label>
      <input id="datasource-cluster" value={value} maxLength={80} list="datasource-clusters"
        onChange={(e) => onChange(e.target.value)} className={dsFieldCls}
        placeholder={detected ? `Detected: ${detected}` : "Detected from the address"} />
      <datalist id="datasource-clusters">
        {data.clusters.map((c) => <option key={c.name} value={c.name} />)}
      </datalist>
      <p className="text-[10px] text-slate-500">Datasources of one system are drawn together. Empty: carrier detects it.</p>
    </div>
  );
}

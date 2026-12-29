/** Automatic cleanup of scripts, agents and runs: `/autoclean`, its rules in `/settings/autoclean` (super admins). */
import { isApiStatus, request } from "./api";

export type CleanMode = "disabled" | "unused" | "unreferenced" | "both";

export interface CleanRule {
  mode: CleanMode;
  /** How long "unused" is. */
  days: number;
}

export interface RunCleanRule {
  enabled: boolean;
  combine: "and" | "or";
  /** Per workflow; these are never deleted, also with "or". */
  keep_latest: number | null;
  successful: boolean;
  failed: boolean;
  older_than: { value: number; unit: "hours" | "days" } | null;
}

export interface AutocleanSettings {
  scripts: CleanRule;
  agents: CleanRule;
  runs: RunCleanRule;
}

/** The rules as stored; `version` goes back with a change, so that nobody overwrites another's. */
export interface AutocleanRules {
  value: AutocleanSettings;
  version: number;
}

export type CleanKind = "script" | "agent" | "run";

export interface AutocleanLogEntry {
  id: string;
  at: string;
  scripts: number;
  agents: number;
  runs: number;
  items: { kind: CleanKind; id: string; name: string; reason: string }[];
  errors: string[];
}

export interface AutocleanOverview {
  last_run: AutocleanLogEntry | null;
  /** Whether carrier has recorded any use yet; without it nothing counts as unused. */
  usage_known: boolean;
  trash: number;
  trash_days: number;
}

export interface CleanPreviewPart {
  count: number;
  /** At most 200 of them. */
  items: { id: string; name: string; last_used_at: string | null; reason: string }[];
  /** Without usage data: never cleaned for not being used. */
  unknown: number;
}

export interface AutocleanPreview {
  scripts: CleanPreviewPart;
  agents: CleanPreviewPart;
  runs: { count: number; workflows: { workflow_id: string; name: string; count: number; oldest: string; newest: string }[] };
}

export interface TrashedItem {
  id: string;
  kind: CleanKind;
  item_id: string;
  name: string;
  reason: string;
  deleted_at: string;
  expires_at: string;
}

export interface CleanPin {
  kind: CleanKind;
  id: string;
  by: string | null;
  at: string;
}

const AUTOCLEAN = "/autoclean";
const RULES = "/settings/autoclean";
const pinPath = (kind: CleanKind, id: string) => `${AUTOCLEAN}/pins/${kind}/${encodeURIComponent(id)}`;

/** Null on a carrier without automatic cleanup. */
export async function getAutocleanSettings(): Promise<AutocleanRules | null> {
  try {
    return await request<AutocleanRules>(RULES);
  } catch (err) {
    if (isApiStatus(err, 404)) return null;
    throw err;
  }
}

export async function saveAutocleanSettings(value: AutocleanSettings, version: number): Promise<AutocleanRules> {
  return request<AutocleanRules>(RULES, { method: "PUT", body: JSON.stringify({ value, version }) });
}

/** What these settings would delete now. Deletes nothing. */
export async function previewAutoclean(settings: AutocleanSettings): Promise<AutocleanPreview> {
  return request<AutocleanPreview>(`${AUTOCLEAN}/preview`, { method: "POST", body: JSON.stringify(settings) });
}

export async function getAutocleanOverview(): Promise<AutocleanOverview> {
  return request<AutocleanOverview>(AUTOCLEAN);
}

export async function listAutocleanLog(): Promise<AutocleanLogEntry[]> {
  return (await request<{ entries: AutocleanLogEntry[] }>(`${AUTOCLEAN}/log?limit=50`)).entries;
}

export async function listAutocleanTrash(): Promise<TrashedItem[]> {
  return (await request<{ items: TrashedItem[] }>(`${AUTOCLEAN}/trash`)).items;
}

/** Brings the item back and pins it, so that the same rule does not take it again. */
export async function restoreFromTrash(id: string): Promise<void> {
  await request<unknown>(`${AUTOCLEAN}/trash/${encodeURIComponent(id)}/restore`, { method: "POST" });
}

/** What is never cleaned; null on a carrier without automatic cleanup. */
export async function listCleanPins(): Promise<CleanPin[] | null> {
  try {
    return (await request<{ pins: CleanPin[] }>(`${AUTOCLEAN}/pins`)).pins;
  } catch (err) {
    if (isApiStatus(err, 404)) return null;
    throw err;
  }
}

export async function setCleanPin(kind: CleanKind, id: string, pinned: boolean): Promise<void> {
  await request<void>(pinPath(kind, id), { method: pinned ? "PUT" : "DELETE" });
}

/** The script library: search, who uses a script, where it is backed up, and the search model. */
import { ApiError, fetchLlmProviders, isApiStatus, listScriptSummaries, request, type ScriptSummary } from "./api";

// ─── Search ───────────────────────────────────────────────────────────────────

/** Where a script matches the search. */
export interface ScriptMatch {
  fields: Array<"name" | "description" | "code">;
  /** Line of the code with the first match, from 1. */
  line: number | null;
  /** That line, or the beginning of the description. */
  excerpt: string;
}

export type FoundScript = ScriptSummary & { match?: ScriptMatch };

/**
 * Accessible scripts with all words of `query` in name, description or code,
 * the best first; all of them for a blank one. Older backends ignore the
 * search and answer with everything: then names and descriptions are searched here.
 */
export async function searchScripts(query: string): Promise<FoundScript[]> {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return listScriptSummaries();
  const found = await request<FoundScript[]>(`/scripts?${new URLSearchParams({ view: "summary", search: query.trim() })}`);
  if (found.every((script) => script.match)) return found;
  return found.filter((script) => {
    const text = `${script.name} ${script.id} ${script.description ?? ""}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

export interface AiSearchTurn {
  role: "user" | "assistant";
  content: string;
}

export interface AiSearchAnswer {
  answer: string;
  scripts: Array<ScriptSummary & { why: string }>;
}

/** Whether a model for the AI search is configured; older backends have none. */
export async function aiSearchAvailable(): Promise<boolean> {
  try {
    return (await request<{ available?: boolean }>("/scripts/ai-search")).available === true;
  } catch (err) {
    if (err instanceof ApiError) return false;
    throw err;
  }
}

/** The server keeps nothing: `messages` is the whole conversation, the question last. */
export async function askForScripts(messages: AiSearchTurn[]): Promise<AiSearchAnswer> {
  return request<AiSearchAnswer>("/scripts/ai-search", { method: "POST", body: JSON.stringify({ messages }) });
}

// ─── Use and backup ───────────────────────────────────────────────────────────

export interface ScriptUsage {
  id: string;
  workflow_count: number;
  /** Those the caller may see; `hidden_workflows` counts the others. */
  workflows: Array<{ id: string; name: string | null }>;
  hidden_workflows: number;
  creator?: { id: string | null; name: string | null } | null;
  created_at?: string | null;
  /** Null: not used since `recorded_since`. */
  last_used_at?: string | null;
}

/** Null when the backend records no use. */
async function orNull<T>(answer: Promise<T>): Promise<T | null> {
  try {
    return await answer;
  } catch (err) {
    if (isApiStatus(err, 404)) return null;
    throw err;
  }
}

export function listScriptUsage(): Promise<{ scripts: ScriptUsage[] } | null> {
  return orNull(request("/statistics/scripts"));
}

export function getScriptUsage(id: string): Promise<(ScriptUsage & { recorded_since: string | null }) | null> {
  return orNull(request(`/statistics/scripts/${encodeURIComponent(id)}`));
}

export interface BackupState {
  state: "backed_up" | "pending" | "carrier_only" | "failed" | "conflict";
  /** `private`, `shipped`, `no_repository`, or the text of a failure. */
  reason: string | null;
  repo_name: string | null;
  path: string | null;
  synced_at: string | null;
}

export async function getScriptBackup(id: string): Promise<BackupState | null> {
  const body = await orNull(request<{ items?: { script?: Record<string, BackupState> } }>("/backup-state?kind=script"));
  return body?.items?.script?.[id] ?? null;
}

// ─── Settings: the model of the AI search ─────────────────────────────────────

export interface LibrarySettings {
  search_llm: { provider: string; model: string | null } | null;
}

export interface LibrarySection {
  value: LibrarySettings;
  version: number;
  updated_at: string | null;
  updated_by: string | null;
}

/** Null on a backend without this setting. */
export function getLibrarySettings(): Promise<LibrarySection | null> {
  return orNull(request("/settings/library"));
}

/** Refused with 409 when somebody saved since `version`. */
export async function saveLibrarySettings(value: LibrarySettings, version: number): Promise<LibrarySection> {
  return request("/settings/library", { method: "PUT", body: JSON.stringify({ value, version }) });
}

/** The providers that may be chosen, with the default model of those that say it. */
export async function listSearchProviders(): Promise<Array<{ name: string; defaultModel: string | null }>> {
  const body: Awaited<ReturnType<typeof fetchLlmProviders>> & { names?: string[] } = await fetchLlmProviders();
  const names = body.names ?? body.providers.map((p) => p.name);
  return names.map((name) => ({
    name, defaultModel: body.providers.find((p) => p.name === name)?.default_model ?? null,
  }));
}

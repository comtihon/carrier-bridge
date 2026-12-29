/** Chat threads, workflow drafts, chat usage and the `chat` settings section. */
import { ApiError, isApiStatus, request } from "./api";
import { BACKEND_URL } from "./config";
import { getAccessToken } from "./oidc";

/** True when the backend is older than the feature behind this list route. */
export function isMissingRoute(err: unknown): boolean {
  return isApiStatus(err, 404) || isApiStatus(err, 405);
}

// ─── Threads ──────────────────────────────────────────────────────────────────

export type ThreadStatus = "not_started" | "waiting_for_input" | "working" | "finished" | "failed";

export interface ChatThread {
  id: string;
  title: string | null;
  status: ThreadStatus;
  error?: string | null;
  /** Ids of the workflows it drafted, published or not, the latest last. */
  workflows?: string[];
  /** Null for threads from before the backend kept dates. */
  created_at?: string | null;
  updated_at?: string | null;
}

export interface ChatThreadDetail extends ChatThread {
  messages: Array<{ role: string; content: string; tools?: string[] }>;
  /** What it waits to be answered. */
  questions?: string[];
}

const threadPath = (id: string) => `/chat/threads/${encodeURIComponent(id)}`;

export async function listChatThreads(): Promise<ChatThread[]> {
  return (await request<{ threads: ChatThread[] }>("/chat/threads")).threads;
}

export async function createChatThread(): Promise<ChatThread> {
  return request<ChatThread>("/chat/threads", { method: "POST", body: "{}" });
}

export async function getChatThread(id: string): Promise<ChatThreadDetail> {
  return request<ChatThreadDetail>(threadPath(id));
}

export async function renameChatThread(id: string, title: string): Promise<ChatThread> {
  return request<ChatThread>(threadPath(id), { method: "PUT", body: JSON.stringify({ title }) });
}

export async function deleteChatThread(id: string): Promise<void> {
  await request<void>(threadPath(id), { method: "DELETE" });
}

// ─── Usage caps ───────────────────────────────────────────────────────────────

export interface ChatCaps {
  period: "day" | "month";
  tokens: number | null;
  cost_usd: number | null;
  messages: number | null;
}

/** How much of a cap is used. */
export interface UsageStanding {
  scope: "user" | "team";
  id: string;
  name?: string | null;
  period: "day" | "month";
  resets_at: string;
  caps: ChatCaps | null;
  used: { tokens: number; cost_usd: number; messages: number; cost_incomplete?: boolean };
  /** The fullest cap, 1 = all of it. */
  part: number;
  state: "ok" | "warning" | "blocked";
}

export interface ChatUsage {
  blocked: boolean;
  usage: UsageStanding[];
}

export async function getChatUsage(): Promise<ChatUsage> {
  return request<ChatUsage>("/chat/usage");
}

/** Super admins: everybody with a cap or use this month. */
export async function getAllChatUsage(): Promise<UsageStanding[]> {
  return (await request<{ usage: UsageStanding[] }>("/chat/usage/all")).usage;
}

// ─── Drafts ───────────────────────────────────────────────────────────────────

export type DraftChangeKind = "added" | "changed" | "removed";

export type DraftChange =
  | { in: "steps" | "on_finish"; step_id: string; change: DraftChangeKind }
  | { in: "settings"; field: string; change: DraftChangeKind };

export interface DraftProblem {
  /** "error": it cannot be started; "notice": good to know. */
  severity: string;
  workflow_id?: string | null;
  step_id?: string | null;
  message: string;
}

export interface WorkflowDraftSummary {
  workflow_id: string;
  name: string | null;
  /** There is no live workflow yet. */
  is_new: boolean;
  revision: number;
  /** Somebody saved the live workflow since the draft was begun. */
  live_changed: boolean;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface WorkflowDraft extends WorkflowDraftSummary {
  definition: Record<string, unknown>;
  notes?: Array<{ revision: number; text: string; at?: string | null }>;
  problems?: DraftProblem[];
}

const draftPath = (workflowId: string) => `/drafts/workflows/${encodeURIComponent(workflowId)}`;

export async function listWorkflowDrafts(): Promise<WorkflowDraftSummary[]> {
  return (await request<{ drafts: WorkflowDraftSummary[] }>("/drafts/workflows")).drafts;
}

/** Null when the caller has no draft of that workflow. */
export async function getWorkflowDraft(workflowId: string): Promise<WorkflowDraft | null> {
  try {
    return await request<WorkflowDraft>(draftPath(workflowId));
  } catch (err) {
    if (isApiStatus(err, 404)) return null;
    throw err;
  }
}

export async function discardWorkflowDraft(workflowId: string): Promise<void> {
  await request<void>(draftPath(workflowId), { method: "DELETE" });
}

/** Make the draft live. 409: the live workflow (or the draft) changed since; 422: it is not valid. */
export async function publishWorkflowDraft(
  workflowId: string,
  options: { revision: number; overwrite?: boolean },
): Promise<void> {
  await request<unknown>(`${draftPath(workflowId)}/publish`, { method: "POST", body: JSON.stringify(options) });
}

// ─── The answer as a stream ───────────────────────────────────────────────────

export type ChatStreamRequest =
  | { path: "/chat"; body: { message: string; thread_id: string } }
  | { path: "/chat/resume"; body: { thread_id: string; answers: Record<string, string> } };

/** Start a turn. Closing the returned stream ends the turn on the backend. */
export async function openChatStream(
  { path, body }: ChatStreamRequest,
  signal: AbortSignal,
): Promise<ReadableStream<Uint8Array>> {
  const token = await getAccessToken();
  const res = await fetch(`${BACKEND_URL}/api/v1${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => "");
    let detail: unknown;
    try { detail = JSON.parse(text)?.detail; } catch { /* not JSON */ }
    throw new ApiError(res.status, typeof detail === "string" && detail ? detail : `API ${res.status}: ${text || res.statusText}`);
  }
  return res.body;
}

// ─── Settings (super admins) ──────────────────────────────────────────────────

export type ChatEngine =
  | { kind: "llm"; provider: string | null; model: string | null }
  | { kind: "agent"; agent_id: string }
  | { kind: "runtime"; runner_id?: string | null; pool_id?: string | null; acp_agent: string | null; model: string | null };

export interface TeamChatSettings {
  team_id: string;
  /** Null = the engine for everyone. */
  engine: ChatEngine | null;
  /** Null = all, [] = none; ids of `ChatToolGroup` or names of single tools. */
  tools: string[] | null;
  caps: ChatCaps | null;
}

export interface UserChatSettings {
  user_id: string;
  /** Replaces the team's list; null = the team's. */
  tools: string[] | null;
  caps: ChatCaps | null;
}

/** US dollars per million tokens. */
export interface ModelPrice {
  model: string;
  input: number;
  cached_input: number | null;
  output: number;
}

export interface ChatSettings {
  engine: ChatEngine;
  teams: TeamChatSettings[];
  users: UserChatSettings[];
  prices: ModelPrice[];
}

export interface ChatSettingsSection {
  value: ChatSettings;
  version: number;
  updated_at?: string | null;
  updated_by?: string | null;
}

export interface ChatToolGroup {
  id: string;
  tools: Array<{ name: string; description?: string | null }>;
}

export async function getChatSettings(): Promise<ChatSettingsSection> {
  return request<ChatSettingsSection>("/settings/chat");
}

/** 409 when somebody else saved since `version`, 422 with what is wrong. */
export async function saveChatSettings(value: ChatSettings, version: number): Promise<ChatSettingsSection> {
  return request<ChatSettingsSection>("/settings/chat", { method: "PUT", body: JSON.stringify({ value, version }) });
}

export async function listChatTools(): Promise<ChatToolGroup[]> {
  return (await request<{ groups: ChatToolGroup[] }>("/chat/tools")).groups;
}

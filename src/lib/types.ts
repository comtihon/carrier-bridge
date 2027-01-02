import type { RuntimeSelection } from "./agentUsage";
import type { AgentAddonEntry } from "./api";
import type { DanglingRoute, EndRoute } from "./endRoutes";
import type { LoadedWorkflow } from "./loadedDefinition";
// ─── Trace types ─────────────────────────────────────────────────────────────

export interface TraceLlmCall {
  model: string;
  prompt_summary: string;
  response_summary?: string;
  input_tokens?: number;
  output_tokens?: number;
  total_tokens?: number;
  timestamp: string;
}

export interface TraceToolCall {
  tool_name: string;
  input_summary: string;
  output_summary?: string;
  timestamp: string;
}

export interface TraceStateTransition {
  node: string;
  timestamp: string;
}

export interface TraceTokenUsage {
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
}

export interface TraceData {
  llm_calls: TraceLlmCall[];
  tool_calls: TraceToolCall[];
  state_transitions: TraceStateTransition[];
  token_usage: TraceTokenUsage;
  latency_ms: number | null;
  errors: string[];
}

export interface RunTraceResponse {
  run_id: string;
  status: string;
  trace_data: TraceData;
  /** Progress messages reported by spawned k8s agents (pi-agent), e.g. each MCP tool call/result. */
  agent_progress?: string[];
  langsmith_run_id?: string;
  langsmith_url?: string;
}

// ─── Enums ───────────────────────────────────────────────────────────────────

export type WorkflowStatus =
  | "pending"
  | "running"
  | "waiting_approval"
  | "waiting_agent"
  | "waiting_quota"
  | "asking_context"
  | "completed"
  | "failed"
  | "cancelled"
  | "rejected";

const FINISHED_STATUSES: ReadonlySet<string> = new Set<WorkflowStatus>(["completed", "failed", "cancelled", "rejected"]);

/** Whether a run with this status has ended, however it went. */
export function isFinishedStatus(status: string): boolean {
  return FINISHED_STATUSES.has(status);
}

export type RunOutcome =
  | "succeeded"
  | "completed_with_errors"
  | "failed"
  | "cancelled"
  | "rejected";

export type ApprovalStatus =
  | "not_required"
  | "pending"
  | "approved"
  | "rejected";

export type ApprovalGateStatus = "pending" | "approved" | "rejected";

// ─── Data-source deletion approvals ──────────────────────────────────────────

/**
 * One destructive data-source call held for a decision.
 *
 * Mirrors `ApprovalCase` in the backend. The field that matters most is
 * `affected_rows`: the whole gate exists so nobody approves a deletion without
 * seeing how much of it there is.
 */
export type ApprovalCaseStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "expired"
  | "cancelled";

export type ApprovalDecisionSource = "ui" | "slack" | "meta_llm" | "timeout" | "api";

export interface MetaLlmVerdict {
  decision: "approve" | "reject" | "abstain";
  reason: string;
  confidence?: number | null;
  model: string;
  /** True when this verdict *was* the decision — no human was asked. */
  autonomous: boolean;
  history_size: number;
  created_at: string;
}

export interface ApprovalCase {
  id: string;
  status: ApprovalCaseStatus;
  workflow_id: string;
  workflow_name: string;
  run_id: string;
  step_id?: string | null;
  agent_id: string;
  surface: "workflow" | "mcp" | "try_run";
  datasource_id: string;
  datasource_name: string;
  operation: string;
  method: string;
  endpoint: string;
  targets: string[];
  params: Record<string, unknown>;
  affected_rows: number;
  affected_sample: string[];
  /** Which rows, stated without their contents ("row 7"). */
  affected_rows_label?: string;
  /** A delete and a write ask the reviewer a different question. */
  change_kind?: "delete" | "write" | "other";
  /**
   * Label → value context the backend attaches: which document a write
   * targets, and — the one that changes a decision — whether generated code
   * produced the values.
   */
  details?: Record<string, string>;
  history_key: string;
  meta_llm?: MetaLlmVerdict | null;
  decision_source?: ApprovalDecisionSource | null;
  decided_by_name: string;
  decided_by_id: string;
  decided_at?: string | null;
  reason: string;
  /** Set only on an autonomous decision: cancellable until this instant. */
  veto_deadline?: string | null;
  vetoed_by: string;
  slack_channel: string;
  slack_ts: string;
  created_at: string;
  updated_at: string;
  /** Server-rendered one-liner: "<source>.<op> [METHOD] — N rows". */
  summary?: string;
}

/** Which approvals a user may answer: all they see, their team's, only those that name them, or none. */
export type ApprovalLevel = "all" | "team" | "personal" | "none";

/**
 * A queue row: an approval case without the fields nobody reads in a list.
 *
 * The API answers `view=summary` with the case minus its inputs, its resolved
 * targets, its affected sample and its details map. Every one of those is
 * unbounded — on a write case the sample carries a before/after for each cell
 * — so fifty of them crossed the wire to draw fifty one-line rows. They are
 * absent rather than empty, which is why they are optional here: a row cannot
 * claim a case has no parameters, only that it did not ask for them.
 */
export type ApprovalCaseSummary =
  Omit<ApprovalCase, "params" | "targets" | "affected_sample" | "details"> &
  Partial<Pick<ApprovalCase, "params" | "targets" | "affected_sample" | "details">>;

export interface ApprovalListResponse {
  items: ApprovalCaseSummary[];
  total: number;
  limit: number;
  offset: number;
}

export interface ApprovalHistoryResponse {
  history_key: string;
  items: ApprovalCaseSummary[];
  /** Unbroken identical human decisions at the head of the history. */
  streak: number;
  streak_decision: "approved" | "rejected" | null;
  /** How long the streak must get before the meta-LLM decides alone. */
  threshold: number;
  autonomous_next: boolean;
}

/**
 * The `datasource_approval` interrupt payload, as the paused run reports it.
 * Flat by design — the panel renders it without fetching the case.
 */
export interface DatasourceApprovalPayload {
  type: "datasource_approval";
  case_id: string;
  datasource_id: string;
  datasource_name: string;
  operation: string;
  method: string;
  endpoint: string;
  affected_rows: number;
  affected_sample: string[];
  targets: string[];
  params: Record<string, unknown>;
  meta_llm: MetaLlmVerdict | null;
}

// ─── Sub-models ───────────────────────────────────────────────────────────────

export interface ApprovalGate {
  id: string;
  step_id: string;
  status: ApprovalGateStatus;
  feedback?: string;
  reason?: string;
  created_at: string;
  resolved_at?: string;
  metadata?: Record<string, unknown>;
}

export interface PlanTask {
  repository: string;
  description: string;
  priority?: number;
}

export interface PlanResult {
  repositories: string[];
  tasks: PlanTask[];
  summary?: string;
  raw?: string;
}

export interface ToolCallResult {
  step_id: string;
  tool_name: string;
  output?: unknown;
  error?: string;
}

export interface LlmMessage {
  role: "human" | "ai" | "tool";
  content: string;
}

export interface LlmAgentStepResult {
  step_id: string;
  messages: LlmMessage[];
  final_output?: string;
  error?: string;
}

export interface ActionStepResult {
  step_id: string;
  handler?: string;
  url?: string;
  status_code?: number;
  output?: unknown;
  error?: string;
}

export interface ExecutionStepResult {
  step_id: string;
  repository: string;
  status: "completed" | "failed" | "skipped";
  branch?: string;
  pr_url?: string;
  summary?: string;
  error?: string;
}

// ─── WorkflowRun ─────────────────────────────────────────────────────────────

export interface WorkflowRun {
  id: string;
  workflow_id: string;
  workflow_name: string;
  user_request: string;
  session_id?: string;
  user_id?: string;
  status: WorkflowStatus;
  /**
   * How a finished run went, beyond its status (absent on older backends):
   * a run can be `completed` with outcome `completed_with_errors` when a step
   * failed under `ignore_errors` and the run carried on. Null while running.
   * The backend does not store it but derives it from the status: `failed` comes
   * with the status `failed` only, so counts and filters by status miss none.
   */
  outcome?: RunOutcome | null;
  /** Ids of the steps whose status is `failed` (absent on older backends). */
  failed_steps?: string[];
  current_step?: string;
  steps: WorkflowStepDefinition[];
  approval_status: ApprovalStatus;
  approval_gates: ApprovalGate[];
  plan?: PlanResult;
  tool_call_results: ToolCallResult[];
  llm_agent_results: LlmAgentStepResult[];
  action_results: ActionStepResult[];
  execution_results: ExecutionStepResult[];
  intermediate_outputs: Record<string, unknown>;
  interrupt_payload?: Record<string, unknown>;
  /** Names what the run asks now; an answer sends it back, so that it counts for nothing else. */
  approval_request?: string;
  pending_question?: { question: string; options?: string[] | null } | null;
  /** Set while the orchestrator is sleeping on a route's `wait_seconds` delay. */
  waiting_transition?: {
    source: string;
    target: string;
    wait_seconds: number;
    started_at: string;
  } | null;
  error?: string;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  /**
   * True for a row the list endpoint built from a projected document: status
   * and per-step status are real, the per-step inputs, outputs and state are
   * empty because the backend never read them. Rendering one run in full
   * means re-reading it by id.
   */
  partial?: boolean;
  /** Only while it waits for people: whether the decision is the caller's. Absent on older backends. */
  can_approve?: boolean;
  /** "job" for a dynamic-workflow job attempt (a child of parent_run_id). */
  kind?: "workflow" | "job";
  parent_run_id?: string | null;
  /** Dynamic steps' agent DAGs, keyed by step id. */
  dynamic?: Record<string, DynamicRunState>;
  /** Live view of each job attempt's child run, keyed by child run id. */
  dynamic_jobs?: Record<string, DynamicJobRunSummary>;
  /** The integration the run's workflow belongs to (gbrain, sentry, …); absent on older backends. */
  workflow_integration?: string | null;
  /** Set when the run's workflow is a default/system workflow an integration manages. */
  workflow_managed_by?: string | null;
}

// ─── MCP access (per-agent, narrowable per workflow use) ─────────────────────

/** A named access level for one MCP server; "custom" = the tools/permissions given. */
export type McpPreset = "full" | "read_write" | "read_only" | "issues" | "custom";
export type McpPermissionLevel = "read" | "write";

/**
 * What one MCP server may do: the tools (fnmatch globs; null = the
 * integration's own ceiling) and, for a GitHub App server, the App permissions
 * its token is cut down to (null = everything the App has). On a workflow
 * this only ever narrows the agent's own access.
 */
export interface McpAccessLimit {
  preset?: McpPreset;
  tools?: string[] | null;
  permissions?: Record<string, McpPermissionLevel> | null;
  /** Read-only clone of the repo for the agent; absent = true. */
  git_read?: boolean;
}

/** An agent's access to one MCP server; `enabled` absent = true. */
export interface McpServerAccess extends McpAccessLimit {
  enabled?: boolean;
}

/** `true`/`false` is the legacy form: `true` = full access. */
export type McpServerSetting = boolean | McpServerAccess;

/** Per-step narrowing, keyed by server: `null` denies that server for the step. */
export type McpAccessMap = Record<string, McpAccessLimit | null>;

export interface McpPresetLimits {
  tools: string[] | null;
  permissions: Record<string, McpPermissionLevel> | null;
  /** Read-only clone; absent = true. */
  git_read?: boolean;
}

/** One server of GET /integrations/mcp/access-presets. */
export interface McpAccessIntegration {
  name: string;
  enabled?: boolean;
  /** "github_app" for a server whose token is a GitHub App installation token. */
  auth?: string | null;
  transport?: string;
  /** Only a brokered server can be narrowed: carrier withholds a narrowed unbrokered one. */
  brokered?: boolean;
  /** The operator's tool ceiling; null = none. */
  allowed_tools?: string[] | null;
  /** Whether the integration hands out read-only clone credentials at all. */
  git_read?: boolean;
  /** Non-GitHub-App servers only get `full`. */
  presets: Partial<Record<Exclude<McpPreset, "custom">, McpPresetLimits>>;
}

export interface GithubAppPermissions {
  /** "installation": read from the App's installation (a ceiling); "static": a name list only. */
  source: "installation" | "static" | string;
  permissions: Record<string, McpPermissionLevel> | null;
  names: string[];
}

/** GET /integrations/mcp/access-presets. */
export interface McpAccessCatalogue {
  integrations: McpAccessIntegration[];
  preset_names?: McpPreset[];
  permission_levels?: McpPermissionLevel[];
  github_app_permissions?: GithubAppPermissions | null;
}

// ─── Dynamic workflows ───────────────────────────────────────────────────────

export type JobCategory = "planning" | "execution" | "validation" | "integration";
export const JOB_CATEGORIES: JobCategory[] = ["planning", "execution", "validation", "integration"];

/** Mirrors Claude Code's permission modes. */
export type AutomationMode = "ask" | "plan" | "auto" | "bypass";

export interface PoolAgent {
  agent_id: string;
  max_instances?: number;
  /** Empty = the agent may fill any category. */
  categories?: JobCategory[];
  /** Where this agent's jobs run in this workflow; omitted = the agent's default runtime. */
  runtime?: RuntimeSelection;
  /** Addons for this workflow's use, overriding the agent's own of the same type. */
  addons?: AgentAddonEntry[];
  /** Narrows this agent's MCP access in this workflow (never widens it). */
  mcp_access?: McpAccessMap;
}

export interface JobSlot { min: number; max: number }

export interface DynamicStepConfig {
  agent_pool: PoolAgent[];
  /** Narrows MCP access for every job of this step (never widens it). */
  mcp_access?: McpAccessMap;
  jobs?: Partial<Record<JobCategory, JobSlot>>;
  automation?: AutomationMode;
  limits?: {
    max_total_jobs?: number;
    max_handbacks?: number;
    max_delegations?: number;
    max_replans?: number;
    max_parallel?: number;
    /** Tokens all runs for the same pull request may use together; absent = no limit. */
    token_budget?: number | null;
    /** Other limits a newer backend knows (e.g. max_retries, max_review_rounds) round-trip as-is. */
    [limit: string]: number | boolean | null | undefined;
    /** Ask a person for more tokens when the budget is used up, instead of ending. */
    ask_for_tokens?: boolean;
  };
  /** Wait for a person when only they can remove what stops the agents, instead of ending. */
  ask_when_stuck?: boolean;
  dispatcher_provider?: string | null;
  dispatcher_model?: string | null;
  dispatcher_instructions?: string;
  /**
   * Offer carrier's built-in default agent to the dispatcher as the lowest
   * priority: used only when no pool agent fits a job. Absent means true.
   */
  default_agent?: boolean;
  shared_volume?: { mount_point: string; ttl?: string } | null;
  repo?: { url: string; base_branch?: string; verify?: string[] } | null;
  output_key?: string | null;
  request_template?: string;
  /** GitHub repositories (`owner/name` or `name`) the jobs' GitHub token is narrowed to. */
  github_repositories?: string[];
  /** Workflow state key → template, copied out of the step's result. */
  output_mapping?: Record<string, string>;
  /** Slack addon: open decisions (plan, rearrange, questions) go to Slack with Approve / Reject. */
  slack_notifications?: boolean;
  /** Channel id; empty = carrier's default approvals channel. */
  slack_channel?: string;
}

export type DynamicJobStatus = "pending" | "running" | "finished" | "failed" | "waiting" | "skipped" | "cancelled";

export interface DynamicJobAttempt {
  n: number;
  child_run_id?: string | null;
  status: "running" | "finished" | "failed" | "cancelled" | "needs_input";
  started_at: string;
  finished_at?: string | null;
  reason: string;
  feedback?: string | null;
  output?: Record<string, unknown> | null;
  error?: string | null;
}

export interface DynamicJob {
  id: string;
  category: JobCategory;
  agent_id: string;
  title: string;
  prompt: string;
  depends_on: string[];
  owns: string[];
  status: DynamicJobStatus;
  attempts: DynamicJobAttempt[];
  delegated_by?: string | null;
  awaiting: string[];
  created_by: "dispatcher" | "planner" | "delegation" | "human";
}

export type DynamicDecisionKind = "plan" | "handback" | "delegate" | "escalation" | "question" | "stuck";

export interface DynamicDecision {
  id: string;
  kind: DynamicDecisionKind;
  summary: string;
  payload: Record<string, unknown>;
  created_at: string;
  resolved: boolean;
  approved?: boolean | null;
  reason?: string | null;
}

export interface DynamicRunState {
  step_id: string;
  status: "planning" | "running" | "waiting_approval" | "completed" | "failed";
  jobs: DynamicJob[];
  decisions: DynamicDecision[];
  events: Array<{ ts: string; kind: string; job_id?: string | null; detail: string }>;
  replans: number;
  delegations: number;
  expanded: boolean;
  summary?: string | null;
  error?: string | null;
  usage: Record<string, number>;
}

export interface DynamicTokensUsed {
  /** Cached input included. */
  input?: number;
  cached_input?: number;
  output?: number;
  total?: number;
}

/** What a dynamic step's result says about tokens and blockers (all absent on older backends). */
export interface DynamicStepResultUsage {
  tokens_used?: DynamicTokensUsed | null;
  token_budget?: number | null;
  budget_exceeded?: boolean;
  /** Jobs that did not report their usage: a count or their ids. */
  usage_unknown_jobs?: unknown;
  /** Why the repository, not the change, blocks the pull request: a flag, a reason or a list. */
  blocked_by_repository?: unknown;
}

export interface DynamicJobRunSummary {
  status: WorkflowStatus;
  job_id: string;
  pending_question?: { question: string; options?: string[] | null } | null;
  progress: string[];
  error?: string | null;
  updated_at?: string | null;
}

export interface PaginatedRunsResponse {
  runs: WorkflowRun[];
  total: number;
}

/** One row of `GET /workflows/runs/groups`: a workflow's runs, stacked. */
export interface RunGroup {
  workflow_id: string;
  workflow_name: string;
  workflow_integration?: string | null;
  /** The workflow's newest run, shown on top of the stack. */
  latest: WorkflowRun;
  /** `running` covers running, waiting for approval and waiting for an agent. */
  counts: { completed: number; failed: number; running: number };
  /** Every run of the workflow (the counts need not add up to it: cancelled ones etc.). */
  total: number;
}

export interface PaginatedRunGroupsResponse {
  groups: RunGroup[];
  /** Number of groups (workflows with runs). */
  total: number;
}

/**
 * Returns the effective UI status for a run. The backend reports
 * `waiting_approval` for both human_approval and ask_context interrupts;
 * we differentiate them here using `interrupt_payload.type`.
 */
export function effectiveStatus(run: Pick<WorkflowRun, "status" | "interrupt_payload">): WorkflowStatus {
  if (run.status === "waiting_approval" && run.interrupt_payload?.type === "ask_context") {
    return "asking_context";
  }
  return run.status;
}

/**
 * Whether an agent of the run waits for an answer. The question alone says so:
 * the run's status may stay `running` meanwhile. One left on an ended run is
 * out of date.
 */
export function hasPendingQuestion(run: Pick<WorkflowRun, "status" | "pending_question">): boolean {
  return !!run.pending_question && !isFinishedStatus(run.status);
}

/** Whether the run stands still until a person approves or answers. */
export function needsDecision(run: Pick<WorkflowRun, "status" | "interrupt_payload" | "pending_question">): boolean {
  const status = effectiveStatus(run);
  return status === "waiting_approval" || status === "asking_context" || hasPendingQuestion(run);
}

// ─── API Request/Response ────────────────────────────────────────────────────

export interface WorkflowRequest {
  workflow_id: string;
  user_request: string;
  session_id?: string;
  user_id?: string;
  metadata?: Record<string, unknown>;
}

export interface ApproveRequest {
  // Usually field → replacement text; a dynamic-workflow decision also takes
  // structured values (an edited job list, answers to an agent's questions).
  corrections?: Record<string, unknown>;
  /** A note for whoever goes on with the work. */
  reason?: string;
  /** `approval_request` of the run as it was shown. */
  request?: string;
}

export interface RejectRequest {
  reason?: string;
  /** `approval_request` of the run as it was shown. */
  request?: string;
}

// ─── Workflow Definitions (static, from backend /workflows/*.json) ────────────

// ─── Ownership & visibility ──────────────────────────────────────────────────

/**
 * Scope of a resource, broadest first: everyone, the owner's team, the owner.
 * A resource may only use resources of the same or broader scope (and a team
 * resource only its own team's), so nothing can depend on what some of its
 * viewers cannot see.
 */
export type Visibility = "public" | "team" | "private";

/**
 * Who a user-created resource belongs to and who else may see it.
 *
 * All optional: a backend without per-user visibility sends none of these, and
 * the UI then behaves as it always did — everything shared, everything editable.
 * `can_edit` is the backend's verdict for the caller (owner or admin), so the UI
 * never compares subjects itself.
 */
export interface Ownership {
  visibility?: Visibility;
  owner_id?: string | null;
  owner_name?: string | null;
  /** The team a `team` resource belongs to. */
  team_id?: string | null;
  team_name?: string | null;
  can_edit?: boolean;
  /**
   * Set when the item comes from a definition repository (agents, workflows,
   * runtime pools, runners). Absent on older backends and on ordinary items.
   */
  source?: ItemSource | null;
}

// ─── Definition repositories ─────────────────────────────────────────────────

/**
 * `read_only`: the item cannot be changed in carrier (duplicate it instead).
 * `read_write`: saving an agent or workflow commits and pushes the file first.
 * `backup`: carrier writes its items to git and replaces changes made there.
 * `both`: changes go both ways.
 */
export type DefinitionRepoMode = "read_only" | "read_write" | "backup" | "both";

/** Which side wins; what an admin chooses, `mode` is how carrier does it. Absent on older backends. */
export type SourceOfTruth = "git" | "carrier" | "both";

export type RepoItemKind = "agent" | "workflow" | "script";

export interface RepoItemProblem {
  kind: RepoItemKind;
  id: string;
  path: string;
  reason: string;
}

/** Both versions of an item that changed on both sides; null = deleted there. */
export interface RepoConflictView {
  kind: RepoItemKind;
  id: string;
  path: string;
  carrier: string | null;
  git: string | null;
}

/** Where a repository-managed item comes from, stamped on every sync. */
export interface ItemSource {
  repo_id: string;
  repo_name?: string | null;
  /** File path inside the repository. */
  path?: string | null;
  /** Commit the item was last synced from. */
  commit?: string | null;
  mode: DefinitionRepoMode;
}

export type DefinitionRepoAuthKind = "none" | "token" | "ssh" | "github_app";

/** A write-only secret: typed (encrypted by carrier), a Secret Manager reference, or a backend config key. */
export type DefinitionRepoSecretInput =
  | { value: string }
  | { secret_ref: string }
  | { from_config: string };

/** Auth as the backend returns it: secrets only as "set". */
export interface DefinitionRepoAuthView {
  kind: DefinitionRepoAuthKind;
  username?: string | null;
  token_set?: boolean;
  private_key_set?: boolean;
  known_hosts?: string | null;
}

/** Auth as sent: a secret left out of a PUT keeps the stored one. */
export type DefinitionRepoAuthWrite =
  | { kind: "none" | "github_app" }
  | { kind: "token"; username: string; token?: DefinitionRepoSecretInput }
  | { kind: "ssh"; known_hosts: string; private_key?: DefinitionRepoSecretInput };

export type DefinitionRepoSyncState = "never" | "ok" | "error" | "syncing";

export interface DefinitionRepoProblem {
  path: string;
  error: string;
}

export interface DefinitionRepoCounts {
  agents?: number;
  workflows?: number;
  scripts?: number;
  pools?: number;
  runners?: number;
}

export interface DefinitionRepoStatus {
  state: DefinitionRepoSyncState;
  commit?: string | null;
  synced_at?: string | null;
  error?: string | null;
  counts?: DefinitionRepoCounts | null;
  problems?: DefinitionRepoProblem[] | null;
  /** Changes in carrier that are not in git yet. */
  pending?: number;
  /** E.g. a change made in git that the backup replaced. */
  warnings?: DefinitionRepoProblem[] | null;
  conflicts?: RepoItemProblem[] | null;
  /** Never sent to git, e.g. because they look like they hold a credential. */
  blocked?: RepoItemProblem[] | null;
  /** Too many deletions for one sync: they wait for a yes. Entries are `<kind>:<id>`. */
  held_deletions?: { in_git?: string[]; in_carrier?: string[] } | null;
}

export interface DefinitionRepo {
  id: string;
  name: string;
  url: string;
  ref: string;
  path?: string | null;
  mode: DefinitionRepoMode;
  source_of_truth?: SourceOfTruth;
  visibility: Visibility;
  team_id?: string | null;
  owner_id?: string | null;
  trusted: boolean;
  prune: boolean;
  enabled: boolean;
  poll_interval_s: number;
  auth: DefinitionRepoAuthView;
  webhook_url?: string | null;
  status?: DefinitionRepoStatus | null;
  created_by?: string | null;
  created_at?: string | null;
  /** `GET /definition-repos/{id}` only: what the repository brought. */
  items?: Array<{ kind: string; id: string; name?: string | null; path?: string | null }>;
}

/** POST / PUT body. On PUT, a secret left out of `auth` is kept. */
export interface DefinitionRepoWrite {
  id?: string;
  name: string;
  url: string;
  ref: string;
  path: string;
  /** Either this or `source_of_truth`; neither on a PUT = unchanged. */
  mode?: DefinitionRepoMode;
  source_of_truth?: SourceOfTruth;
  visibility: Visibility;
  team_id?: string | null;
  owner_id?: string | null;
  trusted: boolean;
  prune: boolean;
  enabled: boolean;
  poll_interval_s: number;
  auth: DefinitionRepoAuthWrite;
}

/** POST answer: the repository plus its webhook secret, shown once. */
export interface DefinitionRepoCreated extends DefinitionRepo {
  webhook_secret: string;
}

/** Rotation answer: the new secret, shown once. */
export interface DefinitionRepoWebhookSecret {
  webhook_secret: string;
  webhook_url?: string | null;
}

export type GrantAccess = "read" | "read_write";
export type GranteeType = "user" | "workflow";

/** Access to a datasource, agent or workflow for a user or workflow its visibility leaves out. */
export interface ResourceGrant {
  id: string;
  grantee_type: GranteeType;
  grantee_id: string;
  /** Name at grant time; null for a workflow the granter cannot see. */
  grantee_name?: string | null;
  access: GrantAccess;
  granted_by?: string | null;
  granted_by_name?: string | null;
  granted_at?: string | null;
}

/** Grant fields a datasource, agent or workflow read carries (absent on backends without grants). */
export interface Sharing {
  /** Only for callers who may share it. */
  grants?: ResourceGrant[];
  /** Whether the caller may grant and revoke. */
  can_share?: boolean;
  /** The caller's own user grant, if that is how they see it. */
  granted_access?: GrantAccess | null;
  /** Set when listed for a workflow (`workflow_id`) the source is granted to. */
  granted_to_workflow?: GrantAccess | null;
}

/**
 * Integration-managed workflows (gbrain today; Sentry and GitHub later).
 * All four are absent on older backends and null on ordinary workflows.
 */
export interface IntegrationWorkflowFields {
  /** The integration a workflow belongs to: set on its default workflows and on their copies. */
  integration?: string | null;
  /** `integration:<name>` on a default workflow the integration may reset; a copy has none. */
  managed_by?: string | null;
  /** Which default of the integration's pack this is. */
  default_key?: string | null;
  pack_version?: string | null;
}

/** Whether a default workflow still matches its pack: untouched, edited, or deleted. */
export type DefaultWorkflowState = "default" | "modified" | "missing";

/** `GET /integrations/{name}/dependents`: whether it is on, and what stops working without it. */
export interface IntegrationDependents {
  name: string;
  configured: boolean;
  enabled: boolean;
  deletable: boolean;
  why_not?: string | null;
  workflows: Array<{ id: string; name: string; enabled?: boolean; reason?: string | null }>;
  agents: Array<{ id: string; name: string; reason?: string | null }>;
}

/** One row of `GET /integrations/{integration}/default-workflows`. */
export interface DefaultWorkflowEntry {
  default_key: string;
  /** Null when the default was deleted (`missing`). */
  workflow_id: string | null;
  state: DefaultWorkflowState;
  enabled: boolean;
  name?: string | null;
  description?: string | null;
  /** Version of the pack's definition, and of the one installed (null when missing). */
  pack_version?: string | null;
  installed_version?: string | null;
  /** "global" or a team id: whose brain these defaults belong to. */
  scope?: string | null;
  /** One for all brains on the same server; `scope` may then be another brain than was asked for. */
  per_server?: boolean;
  /** Workflow ids of left-over copies of a per-server workflow in other scopes. */
  duplicates?: string[];
}

/** `POST /integrations/{integration}/default-workflows/recreate`. */
export interface RecreateDefaultWorkflowsResult {
  recreated: string[];
  created: string[];
  /** Switched on because they took over work of a workflow that was on. */
  switched_on?: string[];
}

/** One entry of the step-type catalogue (`GET /step-types`). */
export interface StepTypeInfo {
  type: string;
  label?: string;
  /** The integration the node needs (e.g. "gbrain"); null for built-in nodes. */
  integration?: string | null;
  trigger?: boolean;
  /** Integration nodes: the scope ("global" or team id) they are active for. */
  scope?: string | null;
  description?: string;
  fields?: StepTypeField[];
}

/** One config field of a catalogue step type. */
export interface StepTypeField {
  name: string;
  kind: string;
  required?: boolean;
  default?: unknown;
  options?: string[];
  description?: string;
}

export interface WorkflowDefinition extends Ownership, Sharing, IntegrationWorkflowFields {
  id: string;
  name: string;
  description: string;
  readonly?: boolean;
  /** False means the backend refuses every trigger and every manual start.
   *  Absent (older backends) reads as enabled. */
  enabled?: boolean;
  /** Starred by the caller; absent on older backends. */
  starred?: boolean;
  /** Carrier's own or an integration's; absent on older backends. */
  system?: boolean;
  steps: WorkflowStepDefinition[];
}

export type StepStatus = "pending" | "running" | "finished" | "failed" | "skipped" | "waiting_clarification" | "waiting_approval" | "waiting_quota";

export interface WorkflowStepDefinition {
  id: string;
  type: "fetch" | "llm" | "plan" | "approval" | "http" | "action" | "execute" | "result" | "workflow" | "agent";
  name?: string;
  description?: string;
  status?: StepStatus;
  /** What the step was given; null before it starts and in the rows of a list. */
  input?: Record<string, unknown> | null;
  output?: Record<string, unknown>;
  error?: string | null;
  /** Why the step ended as it did: the error of a failed step, or e.g.
   *  "skipped: when 'x' was falsy". Null for a clean finish; absent on older backends. */
  status_reason?: string | null;
  /** combined_datasource only: per-part execution summary (absent on older backends). */
  parts?: RunPartStatus[];
  /** combined_datasource only: id of the part whose output became the step output. */
  output_part?: string;
}

// ─── combined_datasource ─────────────────────────────────────────────────────

/** Part kinds a `combined_datasource` step can hold, in execution order. */
export type CombinedPartType = "data_source" | "python" | "combined_datasource";

/**
 * One part of a `combined_datasource` step. Parts run in order and can read
 * earlier parts by id (params templates `{cand[ids]}`, python `parts["id"]`,
 * `stream: <part id>`). Unknown keys are carried through untouched.
 */
export interface CombinedPart {
  id: string;
  type: CombinedPartType | string;
  // data_source
  source?: string;
  operation?: string;
  params?: Record<string, unknown>;
  // python
  script_id?: string;
  code?: string;
  stream?: string;
  // nested combined_datasource
  parts?: CombinedPart[];
  output?: string;
  [key: string]: unknown;
}

export type RunPartStatusValue = "finished" | "failed" | "skipped" | "running" | "pending";

/** What a run reports for one part of a combined_datasource step. */
export interface RunPartStatus {
  id: string;
  type?: string;
  status?: RunPartStatusValue | string;
  started_at?: string | null;
  duration_ms?: number | null;
  records?: number | null;
  calls?: number | null;
  error_count?: number | null;
  errors?: string[] | null;
  parts?: RunPartStatus[] | null;
}

// ─── Editable workflow types (editor ↔ backend API) ──────────────────────────

export type WorkflowStepType = WorkflowStepDefinition["type"];

/** Real backend step types (used for create/update API calls). */
export type ApiStepType =
  | "llm"
  | "llm_structured"
  | "mcp"
  | "human_approval"
  | "ask_context"
  | "execute"
  | "workflow"
  | "cron"
  | "http"
  | "pubsub"
  | "sentry_trigger"
  | "sentry"
  | "http_call"
  | "python"
  | "parallel"
  | "join"
  | "proceed_or"
  | "storage"
  | "slack"
  | "switch"
  | "langgraph-agent"
  | "claude-agent"
  | "data_source"
  | "combined_datasource"
  | "data"
  | "dynamic"
  | "dynamic_gate"
  | "gbrain_maintenance"
  | "gbrain_call"
  | "gbrain_events"
  | "gbrain_next_item"
  | "github"
  | "github_trigger"
  | "git";

/**
 * Config of the three gbrain nodes as the editor holds it. Only the fields of
 * the node's own type are saved (see `gbrainConfigToApi`).
 */
export interface GbrainStepConfig {
  /** "team", "global" or the workflow's own team id; unset = the team's brain, else the global one. */
  brain?: string;
  // gbrain_maintenance
  phase?: string;
  source_id?: string;
  max_items?: number;
  max_usd_per_batch?: number;
  max_batches?: number;
  until_done?: boolean;
  /** gbrain_maintenance: total budget; gbrain_next_item: stop before an item that would exceed it. */
  max_usd?: number;
  dry_run?: boolean;
  // gbrain_call
  operation?: string;
  /** The `arguments` object as typed (JSON text), parsed on save. */
  arguments_text?: string;
  // gbrain_events (trigger)
  types?: string[];
  poll_interval_s?: number;
  /** Where a new trigger starts reading the outbox (backend default: latest). */
  start_from?: "latest" | "earliest";
  // gbrain_next_item
  /** Placeholder naming the planned item list, e.g. "{plan.result.items}". */
  items?: string;
}

export type DataSelectionFormat = "jsonl" | "json" | "csv";

/**
 * One file a `data` step makes downloadable.
 *
 * `name` becomes the filename, which is why it has to be unique within the step
 * and non-empty. Nothing here transforms anything: `from` is read out of state
 * and written to a file, and the state the next step sees is untouched.
 */
export interface DataSelection {
  name: string;
  from: string;
  format: DataSelectionFormat;
}

export interface StructuredOutputField {
  name: string;
  type: "bool" | "str" | "int" | "float";
  description?: string;
}

/** Notification fired when a human_approval step enters waiting_approval. */
export interface NotifyConfig {
  url?: string;
  method?: string;
  headers?: Record<string, string>;
  auth?: {
    type?: "bearer" | "basic";
    token?: string;     // bearer
    username?: string;  // basic
    password?: string;  // basic
  };
  payload?: Record<string, unknown>;
}

export interface EditableNodeConfig {
  id: string;
  type: ApiStepType;
  name: string;
  description?: string;
  // ── dynamic: the step's whole config, passed through as-is ─────────────────
  dynamic?: DynamicStepConfig;
  /**
   * Step types this editor has no dedicated fields for (github, github_trigger,
   * dynamic_gate, ...): every field of the API step except the common ones
   * and the routing, kept so a save does not drop them.
   */
  passthrough?: Record<string, unknown>;
  /** The step as it was loaded; a save changes only what was edited (see `loadedDefinition`). */
  loaded?: Record<string, unknown>;
  /** Condition for running the step at all; routes have their own. */
  when?: string;
  /** People (email or user id) who may answer this step's approvals, besides the workflow's own. */
  approvers?: string[];
  /** Routes to `END`, which the canvas draws no edge for (see `endRoutes`). */
  end_routes?: EndRoute[];
  /** Routes to steps that do not exist, which the canvas draws no edge for either. */
  dangling_routes?: DanglingRoute[];
  success_criteria?: string;
  fail_criteria?: string;
  // ── llm + llm_structured ──────────────────────────────────────────────────
  llm_provider?: string;
  model?: string;
  system_prompt?: string;
  user_template?: string;
  output_key?: string;
  output_mapping?: Record<string, string>;
  // ── llm_structured only ──────────────────────────────────────────────────
  output_fields?: StructuredOutputField[];
  fail_if_false?: string[];
  bind_mcp_tools?: boolean;
  max_iterations?: number;
  /** Maximum times this node may execute before the run fails (loop guard). */
  max_loops?: number;
  // ── mcp ──────────────────────────────────────────────────────────────────
  tool?: string;
  tool_input?: Record<string, string>;
  // ── ask_context ──────────────────────────────────────────────────────────
  questions_key?: string;   // state key holding the list of questions (from a previous step)
  // ── human_approval ───────────────────────────────────────────────────────
  interrupt_payload?: Record<string, string>;
  notify?: NotifyConfig;
  // ── execute ──────────────────────────────────────────────────────────────
  repo_template?: string;
  instructions_template?: string;
  conversation_id?: string;
  /** When true, an exception inside the node fails the run immediately.
   *  When false/unset, the error is captured under output_key so the next node
   *  can decide whether to retry or proceed. */
  stop_on_failure?: boolean;
  // ── workflow (sub-workflow spawn) ─────────────────────────────────────────
  workflow_id?: string;
  input_template?: string;
  // ── cron trigger ─────────────────────────────────────────────────────────
  schedule?: string;
  timezone?: string;
  request_template?: string;
  // ── pubsub trigger (Google Cloud Pub/Sub) ────────────────────────────────
  topic?: string;
  /** Existing subscription to pull from; blank = created on first use. */
  subscription?: string;
  /** Id of the event supplying topic / schema / subscription. */
  event?: string;
  /** Pre-events spelling of `event`; still read from stored definitions. */
  datasource?: string;
  project_id?: string;
  /** Event schema as typed — kept as text so a half-written JSON object edits. */
  event_schema_text?: string;
  // ── http trigger (inbound webhook) ───────────────────────────────────────
  /** "any": a valid bearer token or a valid HMAC signature. */
  auth_mode?: "hmac" | "bearer" | "any";
  webhook_secret?: string;
  /** Header carrying the HMAC signature; default X-Webhook-Signature. */
  signature_header?: string;
  bearer_token?: string;
  // ── http_call (outbound HTTP request) ────────────────────────────────────
  url?: string;
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  headers?: Record<string, string>;
  body?: Record<string, string>;
  /** An answer of 400 and above is a result {status, body} like any other. */
  ignore_http_errors?: boolean;
  // ── python ────────────────────────────────────────────────────────────────
  code?: string;
  /** Library script to run instead of the inline `code` above. */
  script_id?: string;
  /** Run isolated from the backend's env vars, tools, bash and libraries. */
  sandbox?: boolean;
  sandbox_runtime?: "local" | "docker" | "k8s";
  /** Image used by the docker / k8s sandbox runtimes. */
  sandbox_image?: string;
  /** Sandbox wall-clock limit, in seconds. */
  timeout_seconds?: number;
  // ── data_source ──────────────────────────────────────────────────────────
  source?: string;
  operation?: string;
  /**
   * Datasource operation inputs. `unknown` because an operation may declare
   * `object` / `array` / `number` / `boolean` params, and typing this as
   * strings is what put `[object Object]` in the editor and made those params
   * unauthorable.
   *
   * Pagination is NOT in here. The operation declares how it pages and the
   * executor drives it; a step says how much it wants via `limit`.
   */
  params?: Record<string, unknown>;
  // ── combined_datasource ──────────────────────────────────────────────────
  /** Ordered parts, saved back exactly as loaded/edited. */
  parts?: CombinedPart[];
  /** API `output`: the part whose output becomes the step output (default: last). */
  output_part?: string;

  // ── data ─────────────────────────────────────────────────────────────────
  /** What this step makes downloadable. It reads state and changes nothing. */
  selections?: DataSelection[];
  // ── parallel ─────────────────────────────────────────────────────────────
  max_parallel?: number;
  // ── join ─────────────────────────────────────────────────────────────────
  max_timeout?: number;
  failure_policy?: 'and' | 'or';
  // ── storage ──────────────────────────────────────────────────────────────
  // Scoped to the owning workflow by the backend; there is deliberately no
  // field here to name another workflow's storage.
  // `action` is shared with the slack step below — 'delete' means "delete an
  // entry" for storage and "delete a message" for slack, and the step type
  // decides which set of values the panel offers.
  action?: 'get' | 'set' | 'delete' | 'keys'
         | 'post' | 'reply' | 'history' | 'thread' | 'dm';
  key?: string;
  value?: unknown;
  // ── slack (messaging) ────────────────────────────────────────────────────
  // Deliberately no token field: the provider reads SLACK_BOT_TOKEN from the
  // deployment's settings, so a credential can never be saved into a workflow
  // definition. `provider` is what makes a second provider (WhatsApp, Teams) a
  // registry entry rather than a new step type.
  provider?: string;
  channel?: string;
  text?: string;
  thread_id?: string;
  user_id?: string;
  message_id?: string;
  oldest?: string;
  /**
   * Max records to fetch. Shared, like the rest of this bag: for `slack` it
   * caps a channel read, for `data_source` it caps how many records the
   * operation collects. Unset on a `data_source` step means every page — the
   * executor walks a paginated operation until the API says it is done.
   */
  limit?: number;
  /** State path to a list of {thread_id, text} to reply to in one step. */
  items?: string;
  /** Do not post a reply whose exact text is already in the thread. */
  skip_if_replied?: boolean;
  /** Store an error under output_key and go on instead of failing the run. */
  ignore_errors?: boolean;
  // ── sentry_trigger (Sentry webhook trigger; needs the Sentry integration) ──
  /** Issue actions that start a run: created, unresolved (regression), resolved, assigned, ignored, triggered (alert rule). */
  sentry_actions?: string[];
  /** Project slugs (or numeric ids); empty = every project. */
  sentry_projects?: string[];
  /** Issue levels; empty = every level. */
  sentry_levels?: string[];
  /** One run per issue within this window; unset = backend default, 0 = no dedup. */
  dedup_window_seconds?: number;
  // ── langgraph-agent + gbrain: the visit's brain write prefixes ─────────────
  /** A prefix list, or one placeholder such as "{item.slug_prefixes}". */
  brain_write_prefixes?: string[] | string;
  // ── sentry (one operation on one Sentry issue) ────────────────────────────
  // `operation` and `text` are shared with data_source / slack above.
  issue_id?: string;
  /** API `status` (resolved | resolvedInNextRelease | unresolved | ignored). */
  sentry_status?: string;
  assignee?: string;
  pr_url?: string;
  // ── gbrain_maintenance / gbrain_call / gbrain_events (gbrain integration) ──
  /** Kept in one bag so it cannot collide with the shared `operation`/`limit` fields above. */
  gbrain?: GbrainStepConfig;
  // ── proceed_or ───────────────────────────────────────────────────────────
  // Intentionally configuration-free: first branch in wins, later ones are cut
  // off by the backend router. There is nothing to tune.
  // ── langgraph-agent ──────────────────────────────────────────────────────
  agent_id?: string;
  runtime_override?: "local" | "docker" | "k8s";
  /** Where this use of the agent runs (overrides runtime_override); omitted = the agent's default. */
  runtime?: RuntimeSelection;
  /** Addons for this use, overriding the agent's own of the same type. */
  addons?: AgentAddonEntry[];
  // `model` (shared with llm above) on an agent step: the ACP session model for this use.
  /** ACP session reasoning effort for this use (codex-acp: low | medium | high | xhigh | max); omitted = the agent's default. May be a {state} template. */
  reasoning_effort?: string;
  /** Further ACP session options for this use ({configId: value}), laid over the agent's agent_input.acp_config_options. */
  acp_config_options?: Record<string, string>;
  image?: string;
  helm_chart?: string;
  health_timeout?: number;
  compression_level?: "none" | "lite" | "full" | "ultra";
  env_vars?: { name: string; from_config?: string; value?: string }[];
  slack_notifications?: boolean;
  // ── slack addon ───────────────────────────────────────────────────────────
  slack_token?: string;
  slack_channel?: string;
  slack_topic?: string;    // injected as {slack_topic} in payload template
  slack_payload?: string;  // JSON string template
  slack_input_key?: string; // which output key's value is posted as Slack message content
  input_mapping?: Record<string, string>; // {state_key: agent_key} — omit to send full state
  // ── pvc addon ─────────────────────────────────────────────────────────────
  pvc_name?: string;
  pvc_mount_point?: string;
  pvc_ttl?: string;
  // ── mcp addon ─────────────────────────────────────────────────────────────
  servers?: Record<string, boolean>;
  // ── agent step: per-step MCP narrowing ────────────────────────────────────
  mcp_access?: McpAccessMap;
  // ── tools addon ───────────────────────────────────────────────────────────
  tools?: Record<string, boolean>;
  // ── s3 addon ──────────────────────────────────────────────────────────────
  s3_bucket?: string;
  s3_path?: string;
  // ── datasource addon ──────────────────────────────────────────────────────
  // Deliberately not `source` / `operation`: those belong to the data_source
  // *step* above, and an addon node and a step node share this config type.
  datasource_id?: string;
  allowed_operations?: string[];
}

/**
 * Access to the shared company memory (gbrain). Set on agents and on
 * workflows; an agent step gets the lower of the two.
 */
export type BrainAccess = "none" | "read" | "write";

export interface EditableWorkflowDefinition {
  id: string;
  name: string;
  description?: string;
  readonly?: boolean;
  use_meta_llm?: boolean;
  use_storage?: boolean;
  /** Shared company memory (gbrain) for this workflow's agents; caps each agent's own setting. */
  brain_access?: BrainAccess;
  /** People (email or user id) who may answer its approvals; undefined when the backend has none. */
  approvers?: string[];
  /** Runs at once; none: no limit. */
  max_concurrency?: number | null;
  nodes: EditableNodeConfig[];
  edges: Array<{
    id: string;
    source: string;
    target: string;
    data?: {
      condition?: string;
      /** Optional delay (seconds) inserted before transitioning to the target node. */
      wait_seconds?: number;
      waypoints?: Array<{ x: number; y: number }>;
    };
  }>;
  /** True when this workflow hasn't been POSTed to the API yet. */
  isNew?: boolean;
  /** A new workflow whose type and settings are still to be chosen; the editor opens on the settings page. */
  setup?: boolean;
  /** What it was loaded from; a save keeps what the editor does not show. */
  loaded?: LoadedWorkflow;
  layout?: Record<string, { x: number; y: number }>;
  addons?: Array<{ id: string; type: "slack" | "pvc" | "mcp" | "tools" | "s3" | "datasource"; attachedTo?: string; position?: { x: number; y: number }; servers?: Record<string, boolean>; tools?: Record<string, boolean>; s3_bucket?: string; s3_path?: string; datasource_id?: string; allowed_operations?: string[] }>;
}

/** Full workflow definition as returned by GET /workflows/{id}. */
export interface ApiWorkflowDefinition extends Ownership, Sharing, IntegrationWorkflowFields {
  id: string;
  name: string;
  description: string;
  readonly?: boolean;
  enabled?: boolean;
  steps: Array<Record<string, unknown>>;
  /** Steps run once when a run ends; not on the canvas. */
  on_finish?: Array<Record<string, unknown>>;
  ui?: Record<string, unknown>;
  use_meta_llm?: boolean;
  use_storage?: boolean;
  brain_access?: BrainAccess;
  /** Only when it has a limit. */
  max_concurrency?: number | null;
  created_at?: string;
  updated_at?: string;
}

// ─── LangGraph Node pipeline ─────────────────────────────────────────────────

export const LANGGRAPH_NODES = [
  "request",
  "fetch_context",
  "llm_agent",
  "plan",
  "approval",
  "run_actions",
  "execute",
  "result",
] as const;

export type LangGraphNode = (typeof LANGGRAPH_NODES)[number];

// Known workflows (loaded from backend workflows/ directory)
export const KNOWN_WORKFLOWS: WorkflowDefinition[] = [
  {
    id: "feature_flow",
    name: "Feature Delivery Flow",
    description: "Single-repo feature delivery: plan → approve → execute via OpenHands.",
    steps: [
      { id: "plan", type: "plan" },
      { id: "approve", type: "approval" },
      { id: "execute", type: "execute" },
      { id: "result", type: "result" },
    ],
  },
  {
    id: "multi_repo_delivery",
    name: "Multi Repository Delivery",
    description: "Coordinated delivery across two repositories sequentially.",
    steps: [
      { id: "plan", type: "plan" },
      { id: "execute_backend", type: "execute" },
      { id: "execute_frontend", type: "execute" },
      { id: "result", type: "result" },
    ],
  },
  {
    id: "design_first_flow",
    name: "Design-First Delivery",
    description: "Fetch Figma + Jira context, then plan and execute.",
    steps: [
      { id: "fetch_figma", type: "fetch" },
      { id: "fetch_jira", type: "fetch" },
      { id: "plan", type: "plan" },
      { id: "execute", type: "execute" },
      { id: "result", type: "result" },
    ],
  },
  {
    id: "mcp_llm_http_flow",
    name: "MCP + LLM + HTTP Flow",
    description: "Fetch MCP data → plan → send HTTP notification.",
    steps: [
      { id: "fetch_data", type: "fetch" },
      { id: "plan", type: "plan" },
      { id: "notify", type: "http" },
      { id: "result", type: "result" },
    ],
  },
  {
    id: "llm_tool_call_flow",
    name: "LLM Tool-Call Flow",
    description: "Pure LLM agent with tool-calling loop — no code execution.",
    steps: [
      { id: "ask_llm", type: "llm" },
      { id: "result", type: "result" },
    ],
  },
  {
    id: "parallel_flow",
    name: "Parallel Fetch + Dual LLM + Dual Approval",
    description: "Parallel fetches, dual LLM processing, two independent approval gates.",
    steps: [
      { id: "fetch_figma", type: "fetch" },
      { id: "fetch_jira", type: "fetch" },
      { id: "llm_design", type: "llm" },
      { id: "llm_tasks", type: "llm" },
      { id: "approve_design", type: "approval" },
      { id: "approve_plan", type: "approval" },
      { id: "result", type: "result" },
    ],
  },
  {
    id: "python_action_flow",
    name: "Python Action Flow",
    description: "Runs a custom Python action handler from the registry.",
    steps: [
      { id: "run_action", type: "action" },
      { id: "result", type: "result" },
    ],
  },
];

// ─── GitHub integration (backend: app/infrastructure/github) ──────────────────

/** How a GitHub secret is held. The value itself never leaves the backend. */
export type GitHubSecretKind = "deployment" | "encrypted" | "secret_ref" | null;
export type GitHubStatus = "not_configured" | "unavailable" | "ok";

/** GET /integrations/github: the App settings in effect, never a secret value. */
export interface GitHubSettings {
  configured: boolean;
  /** In effect: "ui" (an override stored by carrier) or "env" (the deployment's); null = off. */
  source: "env" | "ui" | null;
  env_configured: boolean;
  editable: boolean;
  app_id: string;
  app_slug: string;
  client_id: string;
  api_url: string;
  web_url: string;
  /** Cloud KMS key version holding the App's private key (alternative to `private_key`). */
  kms_key_version: string;
  private_key: GitHubSecretKind;
  webhook_secret: GitHubSecretKind;
  client_secret: GitHubSecretKind;
  private_key_ref: string | null;
  webhook_secret_ref: string | null;
  client_secret_ref: string | null;
  kms_available: boolean;
  /** Paste into the GitHub App's Webhook URL. */
  webhook_url: string;
  /** Paste into the GitHub App's Setup URL. */
  setup_url: string;
  /** App slug and webhook secret are set: "Install on GitHub" works. */
  can_install: boolean;
  /**
   * "Create GitHub App" (GitHub's manifest flow) works: a settings store and a
   * KMS key for the private key GitHub hands over. Absent on older backends.
   */
  can_create_app?: boolean;
  updated_by: string | null;
  updated_at: string | null;
  status: GitHubStatus;
  detail: string | null;
}

/** A secret change: a typed value (encrypted by the backend), a Secret Manager reference, or `{value: ""}` to clear it. */
export type GitHubSecretInput = { value: string } | { secret_ref: string };

export interface GitHubSettingsUpdate {
  app_id?: string;
  app_slug?: string;
  client_id?: string;
  api_url?: string;
  web_url?: string;
  kms_key_version?: string;
  /** Omitted: keep the stored secret. */
  private_key?: GitHubSecretInput;
  webhook_secret?: GitHubSecretInput;
  client_secret?: GitHubSecretInput;
}

/** POST /integrations/github/manifest: "Create GitHub App". */
export interface GitHubManifestRequest {
  /** Organization login to create the App in; blank: the admin's personal account. */
  org?: string;
  /** Blank: "carrier (<host>)". */
  name?: string;
  /** true: any account may install the App; false: only its owner. */
  public: boolean;
  /** Required while an App is configured already. */
  replace: boolean;
}

/** The manifest and GitHub's "New GitHub App" page to POST it to (with a single-use state). */
export interface GitHubManifestStart {
  post_url: string;
  manifest: Record<string, unknown>;
}

export interface GitHubConnectionResult {
  status: GitHubStatus;
  detail: string | null;
}

/** A permission level of a GitHub App, as GitHub names it. */
export type GitHubPermissionLevel = "read" | "write";

/** An App besides the main one. `github` steps name it; agents never get its token. */
export interface GitHubApp {
  name: string;
  /** "ui": stored by carrier; "env": the deployment's. */
  source: "env" | "ui";
  app_id: string;
  app_slug: string;
  kms_key_version: string;
  private_key: GitHubSecretKind;
  private_key_ref?: string | null;
  status: GitHubStatus;
  detail: string | null;
  /** What GitHub reports; empty when it cannot be reached. */
  permissions: Record<string, string>;
  installations: { account: string; repository_selection: "all" | "selected" | string; suspended: boolean }[];
  /** GitHub's page to install the App on repositories. */
  install_url: string | null;
  /** What it may be used for. Absent on an older backend; null: it cannot be read, and the App is not used. */
  limits?: GitHubAppLimits | null;
  updated_by: string | null;
  updated_at: string | null;
}

/** A write fits when every list that is not empty has a glob for it. */
export interface GitHubAppLimit {
  /** Workflow ids. */
  workflows: string[];
  /** "owner/name". */
  repos: string[];
  /** The base branch of the pull request, or the branch written to. */
  branches: string[];
}

/** PUT /integrations/github/apps/{name}/limits replaces both lists. Deny wins; an empty `allow` allows all. */
export interface GitHubAppLimits {
  allow: GitHubAppLimit[];
  deny: GitHubAppLimit[];
}

/** GET /integrations/github/apps. */
export interface GitHubAppsView {
  editable: boolean;
  /** "Create on GitHub" can store the key GitHub hands over. */
  can_create_app: boolean;
  apps: GitHubApp[];
}

/** PUT /integrations/github/apps/{name}: absent = keep. */
export interface GitHubAppUpdate {
  app_id?: string;
  kms_key_version?: string;
  private_key?: GitHubSecretInput;
}

/** POST /integrations/github/apps/{name}/manifest: "Create on GitHub". */
export interface GitHubAppManifestRequest {
  /** The App's name on GitHub, unique there. */
  app_name: string;
  /** Blank: the admin's personal account. */
  organization?: string;
  permissions: Record<string, GitHubPermissionLevel>;
}

/** An installation of the App that carrier acts on. */
export interface GitHubInstallation {
  installation_id: number;
  account: string;
  account_type: string;
  repository_selection: "all" | "selected" | string;
  repositories: string[];
  suspended: boolean;
  /** The installation's settings page on GitHub (change repositories, uninstall). */
  html_url: string;
  created_by: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export const GITHUB_RULE_EVENTS = ["check_run", "check_suite", "pull_request", "push", "dependabot_alert"] as const;
export const GITHUB_UPDATE_TYPES = ["patch", "minor", "major"] as const;

/** One routing rule; every list filter is optional (empty = any). The first enabled match wins. */
export interface GitHubRule {
  name: string;
  enabled: boolean;
  events: string[];
  actions: string[];
  repos: string[];
  /** A pull request's base branch, otherwise the event's branch. */
  branches: string[];
  conclusions: string[];
  authors: string[];
  update_types: string[];
  /** true: pull request events only; false: none; null: either. */
  pull_request: boolean | null;
  action: "workflow" | "auto_merge";
  workflow_id: string;
  dedup_window_seconds: number | null;
  /** Of a rule a setup installed: which one it is, whatever people changed. */
  origin?: string;
  /** "pr_head": once per head commit; "": within `dedup_window_seconds`. */
  dedupe?: string;
  exclude_labels?: string[];
  /** Rules, by name or origin, this one makes room for. */
  yields_to?: string[];
  catch_up?: boolean;
  /** Start again when the pull request got a conflict after its run; needs `dedupe: pr_head`. */
  restart_on_conflict?: boolean;
  /** Those of `exclude_labels` that do not count then. */
  restart_ignores_labels?: string[];
}

/** Guards of the built-in auto-merge; all must hold. main/master are always refused. */
export interface GitHubAutoMergePolicy {
  base_branches: string[];
  authors: string[];
  update_types: string[];
  merge_method: "merge" | "squash" | "rebase";
}

/** What carrier merges by itself. Its other fields belong to the backend, which refuses what it does not know. */
export interface GitHubMergeQueue {
  mode: string;
  repositories: { repository: string; required_checks: string[]; [field: string]: unknown }[];
  [field: string]: unknown;
}

export interface GitHubPolicy {
  rules: GitHubRule[];
  auto_merge: GitHubAutoMergePolicy;
  /** Dependabot group name → the largest update type the group allows. */
  dependabot_groups: Record<string, string>;
  /** Public repositories (globs) whose reviews may use internal documents; absent when there are none. */
  research_in_public_repos?: string[];
  /** Repositories (owner/name) where agents may look up how things run; absent when there are none. */
  research_repositories?: string[];
  /** Absent while nothing is set. */
  merge_queue?: GitHubMergeQueue;
  /** The version a change was made from: storing it is refused (409) when there is a newer one. Absent on an older backend. */
  revision?: string;
}

export interface GitHubPolicyView extends GitHubPolicy {
  /** What a rule's `events` may name. */
  known_events?: string[];
  editable: boolean;
  updated_by: string | null;
  updated_at: string | null;
}

/** Who gets a prerequisite of a setup done: carrier can after a confirmation, or only a person. */
export type SetupNeedStatus = "done" | "carrier" | "user";

export interface SetupNeed {
  key: string;
  /** The repository it is about; null: all of them. */
  target: string | null;
  title: string;
  status: SetupNeedStatus;
  /** Nothing can be installed before it is done. */
  required: boolean;
  detail: string;
  link: string | null;
  /** Files to add by hand, or that carrier would propose; none: carrier does it when the setup is applied. */
  files: { path: string; content: string }[];
}

/** Who works in a place of a setup's workflows. */
export interface SetupCasting {
  roles: string[];
  agent_id: string | null;
  shipped: boolean;
  /** Fitting agents that are not used because others may change them. */
  passed_over: string[];
  /** The workflow does without when nobody fits; else it stops there, or asks a person. */
  optional?: boolean;
  /** Asked only when the workflow allows it for the case at hand, such as a private repository. */
  conditional?: boolean;
  /** The steps this is about; `workflow` is a `default_key`. */
  steps?: { workflow: string; step: string }[];
}

export interface SetupChoiceValue {
  value: string;
  name: string;
}

/** Something to choose about a setup, such as when its workflow runs. */
export interface SetupOption {
  key: string;
  name: string;
  description?: string;
  /** text, schedule, time_zone, choice, targets or target_settings; a newer backend may have others. */
  type: string;
  /** Of a `choice`. */
  choices?: SetupChoiceValue[];
  /** Of `target_settings`: what can be set for each target; without choices it is a text. */
  fields?: { key: string; name: string; choices?: SetupChoiceValue[] }[];
  /** What is installed unless something else is chosen. */
  default: unknown;
  /** What the installed workflow has, else the default; null: nothing is stored. */
  value: unknown;
}

export interface IntegrationSetup {
  key: string;
  name: string;
  description: string;
  includes: string[];
  installed: boolean;
  workflows: DefaultWorkflowEntry[];
  agents: SetupCasting[];
  /** Also those of the setups it includes; absent on older backends. */
  options?: SetupOption[];
  /** Absent on older backends, where every setup does. */
  needs_targets?: boolean;
  needs: SetupNeed[];
}

/** What an integration ships and offers to set up. */
export interface IntegrationSetupsView {
  integration: string;
  label: string;
  configured: boolean;
  skipped: boolean;
  /** Configured, not skipped, and nothing installed. */
  suggested: boolean;
  targets: string[];
  setups: IntegrationSetup[];
}

export interface SetupScope {
  targets: string[];
  /** Only what shall change; the backend keeps the rest. */
  options: Record<string, unknown>;
}

export interface SetupSelection extends SetupScope {
  setups: string[];
  /** The person agreed that carrier opens pull requests for missing files. */
  propose_changes: boolean;
}

/** A repository may get several: one for each branch that needs files. */
export interface SetupProposal {
  target: string;
  url: string | null;
  detail: string;
}

export interface AppliedSetups {
  setups: string[];
  agents: { id: string; outcome: SetupOutcome }[];
  workflows: { id: string; outcome: SetupOutcome }[];
  /** Routing rules added or extended. */
  rules: string[];
  proposals: SetupProposal[];
  open_needs: SetupNeed[];
}

export type SetupOutcome = "created" | "kept" | "updated" | "switched_off";

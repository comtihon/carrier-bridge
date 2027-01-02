// The wire format of chat protocol v1. The source is the Rust crate
// `carrier-chat` (crates/chat/src in ai-agents-carrier); keep both the same.

/** What the backend can do for the caller. */
export interface Capabilities {
  user_id: string | null;
  /** What is not listed does not exist. `assistant`: the chat is on, and a session needs no agent. */
  features: string[];
  /** Who a new session can be open to. Without it every session is private. */
  visibility?: Visibility[];
  /** Those the caller is in. */
  teams?: Team[];
}

export interface Team {
  id: string;
  name: string;
}

/** A user of carrier. The name is what somebody typed: data, never markup. */
export interface Person {
  id: string;
  name: string;
}

/** What the caller may do in a session. */
export interface Rights {
  /** Messages to the AI, answers and interrupt. */
  act: boolean;
  /** Why not, for people. */
  act_reason?: string | null;
  /** Notes to the other people. */
  note: boolean;
  /** Title, visibility and end. */
  manage: boolean;
}

/** Who a session is open to. */
export interface Sharing {
  visibility: Visibility;
  /** With `team`. */
  team_id?: string;
}

export type Visibility = "private" | "team" | "public";

export type SessionState = "idle" | "working" | "needs_you" | "out_of_quota" | "failed" | "closed";

export interface AgentChoice {
  id: string;
  model: string | null;
  effort: string | null;
}

/** How far a user has read. */
export interface Seen {
  pos: number;
  plan_rev: number;
}

export interface SessionView {
  id: string;
  title: string;
  project: string | null;
  /** None in a chat with the assistant, which finds agents for its work itself. */
  agent?: AgentChoice | null;
  assistant?: boolean;
  /** Without it: private. */
  visibility?: Visibility;
  /** With `team`. */
  team_id?: string | null;
  owner?: Person | null;
  /** For the caller. An older carrier does not say, and then it is everything. */
  can?: Rights;
  state: SessionState;
  /** By user id. */
  last_seen: Record<string, Seen>;
  /** Ids of the permissions and questions that wait for the user. */
  open_entries: string[];
  created_at: string;
  updated_at: string;
  /** Grows with the session and with its plan. */
  rev: number;
  goal: string;
  plan_summary: PlanSummary;
  /** The runs the assistant started for this session, the latest last. */
  work?: Work[];
  /** Ids of the workflows it drafted, published or not, the latest last. */
  drafts?: string[];
}

export interface Work {
  run_id: string;
  title: string;
  /** Of the run, in the words of carrier. */
  status: string;
}

export type ItemStatus = "pending" | "in_progress" | "done" | "cancelled" | "needs_human";

export interface PlanSummary {
  total: number;
  pending: number;
  in_progress: number;
  done: number;
  cancelled: number;
  needs_human: number;
  current: CurrentItem | null;
}

export interface CurrentItem {
  id: string;
  title: string;
  status: ItemStatus;
}

export interface Plan {
  /** The id of the session. */
  id: string;
  goal: string;
  rev: number;
  items: PlanItem[];
  history: PlanChange[];
  /** How many older changes `history` does not have any more. */
  history_dropped?: number;
}

export interface PlanItem {
  id: string;
  parent: string | null;
  title: string;
  /** What is required. */
  details: string;
  done_when: string;
  status: ItemStatus;
  result: string | null;
  /** Why it was cancelled. */
  reason: string | null;
  /** What the person is asked. */
  question: string | null;
  files: string[];
  commits: string[];
  /** The end of the transcript when work on it began… */
  first_pos: number | null;
  /** …and when it ended. */
  last_pos: number | null;
  /** Who works on it, when the work was given to an agent. */
  agent?: { id: string; name: string } | null;
  /** Where it is worked on. */
  run_id?: string | null;
  /** The job in that run. Without one the item is the run, and its jobs are below it. */
  job_id?: string | null;
}

export type Author = "agent" | "carrier" | { user: string };

export interface PlanChange {
  /** The `rev` of the plan it led to. */
  rev: number;
  at: string;
  by: Author;
  /** `null`: the goal. */
  item: string | null;
  fields: Record<string, unknown>;
}

export interface Blob {
  key: string;
  /** In bytes. */
  size: number;
}

interface EntryBase {
  id: string;
  /** 1, 2, 3… in the session, without gaps. */
  pos: number;
  at: string;
  rev: number;
  plan_item: string | null;
  /** Set when the text is too long for the entry, which then has only its beginning. */
  blob: Blob | null;
}

export interface Attachment {
  name: string;
  content_type: string;
  blob: Blob;
}

/** `note`: for the other people only. The AI never gets it. */
export type Delivery = "queued" | "sent" | "failed" | "note";

export interface UserEntry extends EntryBase {
  kind: "user";
  text: string;
  attachments: Attachment[];
  delivery: Delivery;
  /** Without one: the owner of the session. */
  author?: Person | null;
}

export interface AgentEntry extends EntryBase {
  kind: "agent";
  text: string;
  /** Still being written. */
  is_open: boolean;
}

export interface ThoughtEntry extends EntryBase {
  kind: "thought";
  text: string;
  is_open: boolean;
}

export type ToolKind = "read" | "edit" | "delete" | "move" | "search" | "execute" | "think" | "fetch" | "other";
export type ToolStatus = "pending" | "in_progress" | "completed" | "failed";

export interface ToolEntry extends EntryBase {
  kind: "tool";
  title: string;
  tool_kind: ToolKind;
  status: ToolStatus;
  input: string;
  output: string;
  /** Paths of the files it changed. */
  diff_files: string[];
}

export interface PermissionOption {
  id: string;
  name: string;
  /** `allow_once`, `allow_always`, `reject_once` or `reject_always`. */
  kind: string;
}

export interface PermissionEntry extends EntryBase {
  kind: "permission";
  title: string;
  options: PermissionOption[];
  /** The id of the option chosen. */
  answer: string | null;
  /** An older carrier gives only an id. */
  answered_by: Person | string | null;
}

export interface Question {
  question: string;
  /** Suggested answers; another text is an answer as well. */
  options: string[];
}

export interface QuestionEntry extends EntryBase {
  kind: "question";
  questions: Question[];
  /** One for each question, in their order. Empty: the question was called off. */
  answers: string[] | null;
  answered_by?: Person | null;
}

export type NoticeLevel = "info" | "warning" | "error";

export interface NoticeEntry extends EntryBase {
  kind: "notice";
  level: NoticeLevel;
  text: string;
}

export type Entry =
  | UserEntry
  | AgentEntry
  | ThoughtEntry
  | ToolEntry
  | PermissionEntry
  | QuestionEntry
  | NoticeEntry;

export interface Append {
  /** The id of the entry. */
  entry: string;
  /** The `rev` of the entry with `text`. */
  rev: number;
  /** Where `text` belongs, in UTF-16 units: what `length` of a string counts. */
  offset: number;
  text: string;
}

export type DraftChangeKind = "added" | "changed" | "removed";

export type DraftChange =
  | { in: "steps" | "on_finish"; step_id: string; change: DraftChangeKind }
  | { in: "settings"; field: string; change: DraftChangeKind };

/** One edit of a workflow draft. */
export interface Draft {
  workflow_id: string;
  /** There is no live workflow yet. */
  is_new: boolean;
  revision: number;
  /** What the edit was for. */
  message: string;
  changes: DraftChange[];
  /** The whole workflow after it. */
  definition: Record<string, unknown>;
}

export type LiveEvent =
  | { event: "entry"; data: Entry }
  | { event: "append"; data: Append }
  | { event: "session"; data: SessionView }
  | { event: "plan"; data: Plan }
  | { event: "draft"; data: Draft }
  | { event: "reset" };

export interface Snapshot {
  session: SessionView;
  plan: Plan;
  /** The newest ones, oldest first. */
  entries: Entry[];
  /** `<epoch>.<seq>`: follow the live changes from here. */
  cursor: string;
}

/** `queue`: after this turn. `now`: interrupts it. */
export type MessageMode = "queue" | "now";

/** An option of a permission, or one answer for each question. */
export type Answer = { answer: string } | { answers: string[] };

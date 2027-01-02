"use client";

import { useState, useCallback, useEffect, useMemo, useRef, Component } from "react";
import type { ErrorInfo, ReactNode } from "react";
import { reportBoundaryError } from "@/lib/sentry";

class WorkflowDetailErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean; error?: string }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError(err: Error) {
    return { hasError: true, error: err?.message };
  }
  componentDidCatch(err: Error, info: ErrorInfo) {
    console.error("[WorkflowDetail] render error:", err, info);
    reportBoundaryError(err, info);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center px-6">
          <p className="text-red-400 text-sm font-medium">Failed to render step detail</p>
          <p className="text-slate-500 text-xs font-mono">{this.state.error}</p>
          <button onClick={() => this.setState({ hasError: false })}
            className="text-xs text-sky-400 hover:underline">Retry</button>
        </div>
      );
    }
    return this.props.children;
  }
}
import { clsx } from "clsx";
import { Wifi, WifiOff, Loader2 } from "lucide-react";
import { useWorkflowRun } from "@/hooks/useWorkflowRun";
import { useWaitingRuns } from "@/hooks/useWorkflowRows";
import { RunsPanel } from "./panels/RunsPanel";
import { WorkflowRunsScreen } from "./factory/WorkflowRunsScreen";
import { WorkflowViewSwitch } from "./factory/WorkflowViewSwitch";
import { useSystemFilter } from "@/hooks/useSystemItems";
import { setWorkflowStar } from "@/lib/listsApi";
import { WorkflowDetail } from "./WorkflowDetail";
import { newWorkflowDraft } from "./dynamic/dynamicWorkflow";
import { SubmitWorkflowModal } from "./SubmitWorkflowModal";
import { ChatScreen } from "./chat/ChatScreen";
import { ChatsPanel } from "./chat/ChatsPanel";
import { DraftScreen } from "./chat/DraftScreen";
import { EarlierChatScreen } from "./chat/EarlierChatScreen";
import { NewChatScreen } from "./chat/NewChatScreen";
import { WorkflowDraftNotice } from "./chat/WorkflowDraftNotice";
import { ScriptEditor, type ScriptDraft } from "./ScriptEditor";
import { AccessSection, IntegrationAccessNote, TeamTag, UsageScopeProvider, canEdit, useCurrentUser, useVisibilityDraft } from "./Visibility";
import { sourceSaveErrorMessage } from "@/lib/definitionRepos";
import { ResourceGrants } from "./ResourceGrants";
import { TeamsPanel } from "./panels/TeamsPanel";
import { AdminView, type AdminTab } from "./admin/AdminView";
import { AdminDockButton } from "./admin/AdminDockButton";
import { SignOutButton } from "./SignOutButton";
import { useGitHubSetupDeepLink } from "./admin/GitHubAdmin";
import type { GitHubSetupStatus } from "@/lib/githubIntegration";
import { BrainsView } from "./admin/BrainsView";
import { EventEditor, emptyEventDraft, eventToDraft, type EventDraft } from "./EventEditor";
import {
  DockContext, DockRail, PANEL_META, PANEL_ORDER, WIDE_PANELS, type DockLayout, type PanelId,
} from "./panels/dock";
import { WorkflowsPanel } from "./panels/WorkflowsPanel";
import { BackBar, ShellNavContext, type ItemRef, type NewKind, type ShellNav } from "./shell/nav";
import { PanelScreen } from "./shell/panelScreens";
import { activatePanelIn, activePanel, closePanelIn, fillingPanel, openPanelIn, togglePinIn, type DockState } from "./shell/panelLayout";
import { TEAM_KEY } from "./screens/TeamScreen";
import { UnsavedChangesProvider, useUnsavedFlag, useUnsavedGuard } from "./shell/unsavedChanges";
import { useDockState, usePanelWidths } from "./shell/usePanelDock";
import { useLatestCallback } from "@/hooks/useLatestCallback";
import { isShowing, toggledCenter } from "@/lib/centerToggle";
import { AgentsPanel } from "./panels/AgentsPanel";
import { PoolsPanel } from "./panels/PoolsPanel";
import { RuntimesPanel } from "./panels/RuntimesPanel";
import { RuntimeConfig } from "./RuntimeConfig";
import { useRunDeepLink } from "@/lib/runDeepLink";
import { useItemAddress, type AddressedItem } from "@/lib/itemAddress";
import { useChatAvailable } from "@/hooks/useChatSessions";
import { LimitsPanel } from "./concurrency/LimitsPanel";
import { ApproveRunnerDialog, ConnectRunnerDialog, useApproveRunnerDeepLink } from "./RunnerDialogs";
import { ApproveAppDialog, useConnectAppDeepLink } from "./AppDialogs";
import type { ConnectAppLink } from "@/lib/connectedApps";
import { ApprovalsPanel } from "./panels/ApprovalsPanel";
import { ApprovalDetail } from "./ApprovalDetail";
import { DatasourcesPanel } from "./panels/DatasourcesPanel";
import { EventsPanel } from "./panels/EventsPanel";
import { LibraryPanel } from "./panels/LibraryPanel";
import { BrainHealthIndicator } from "./BrainAccess";
import { DuplicateWorkflowDialog, WorkflowIntegrationBar } from "./IntegrationWorkflows";
import { integrationOf, visibleWorkflows } from "@/lib/integrationWorkflows";
import { isChatWork } from "@/lib/workflowKind";
import { SentryHealthIndicator } from "./SentryIntegration";
import { WorkflowEditor, AgentEditor, DatasourceEditor, apiWorkflowToEditable, editableToApiPayload } from "./WorkflowEditor";
import {
  countPendingApprovals,
  fetchWorkflows,
  getWorkflowDefinition,
  createWorkflowDefinition,
  updateWorkflowDefinition,
  deleteWorkflowDefinition,
  setWorkflowEnabled,
  getAgent,
  getDatasource,
  getEvent,
  getScript,
  isSuperAdmin,
  isTeamAdmin,
  type ScriptDefinition,
  type EventDefinition,
  type AgentDefinition,
  type DataSourceDefinition,
} from "@/lib/api";
import { effectiveStatus } from "@/lib/types";
import { BACKEND_URL } from "@/lib/config";
import type {
  ApprovalCaseSummary, EditableWorkflowDefinition, WorkflowDefinition,
  Ownership, Sharing, IntegrationWorkflowFields,
} from "@/lib/types";

/** Kept importable from here; it lives in its own file. */
export { WorkflowDefinitionCard } from "./WorkflowDefinitionCard";

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** The integration fields of a workflow, null for an ordinary one. */
function integrationFieldsOf(w: IntegrationWorkflowFields): IntegrationWorkflowFields | null {
  if (!integrationOf(w)) return null;
  return { integration: w.integration, managed_by: w.managed_by, default_key: w.default_key, pack_version: w.pack_version };
}

/** The ownership fields of a resource, and nothing else. */
function ownershipOf(r: Ownership & Sharing): Ownership & Sharing {
  return {
    visibility: r.visibility, owner_id: r.owner_id, owner_name: r.owner_name,
    team_id: r.team_id, team_name: r.team_name, can_edit: r.can_edit,
    can_share: r.can_share, granted_access: r.granted_access, source: r.source,
  };
}

/** Convert a raw API workflow definition to the editable format. */
function toEditable(def: { enabled?: boolean; readonly?: boolean } & Record<string, unknown>): EditableWorkflowDefinition {
  // The list's toggle owns `enabled`: a save must not undo a later click on it.
  const { enabled: _enabled, readonly, ...definition } = def;
  return { ...apiWorkflowToEditable(definition), readonly };
}

// ─── Hidden-workflow filter (localStorage) ────────────────────────────────────

function useHiddenWorkflows() {
  const [hidden, setHidden] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem("copilot_hidden_workflows");
      return raw ? new Set<string>(JSON.parse(raw) as string[]) : new Set();
    } catch {
      return new Set();
    }
  });

  const toggle = useCallback((id: string) => {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      try { localStorage.setItem("copilot_hidden_workflows", JSON.stringify([...next])); } catch {}
      return next;
    });
  }, []);

  return { hidden, toggle };
}

// ─── Main Dashboard ────────────────────────────────────────────────────────────

/** Which editor the centre pane shows. */
type CenterViewName =
  | "run" | "workflow" | "script" | "event" | "agent" | "datasource" | "approval" | "admin" | "brains" | "runtime"
  | "new-chat" | "session" | "earlier-chat" | "draft" | "workflow-runs";
type CenterView = CenterViewName | null;
/** Those that fit a phone. */
const PHONE_VIEWS: ReadonlySet<CenterViewName> = new Set<CenterViewName>(["new-chat", "session", "earlier-chat", "draft", "workflow-runs"]);

/** What the main area shows. `owner`: the panel it was opened from, which closes it when it closes. */
interface MainView {
  view: CenterView;
  owner: PanelId | null;
}

const HOME: MainView = { view: null, owner: null };

/** A view the Back bar returns to; `item` null is a panel's main screen. */
interface HistoryEntry {
  main: MainView;
  label: string;
  item: ItemRef | { kind: "admin"; tab: AdminTab } | { kind: "brains" } | null;
}

const MAX_HISTORY = 20;

export function Dashboard() {
  return (
    <UnsavedChangesProvider>
      <DashboardShell />
    </UnsavedChangesProvider>
  );
}

function DashboardShell() {
  const { hidden: hiddenWorkflows, toggle: toggleHiddenWorkflow } = useHiddenWorkflows();

  const runsSystemFilter = useSystemFilter("runs");
  const waitingForPerson = useWaitingRuns(runsSystemFilter.includeSystem);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const { run: selectedRun, error: selectedRunError, refresh: refreshSelectedRun } = useWorkflowRun(selectedRunId);
  // The workflow whose runs the centre pane shows on its graph.
  const [factoryId, setFactoryId] = useState<string | null>(null);

  const [showModal, setShowModal] = useState(false);

  // ── Dock and main area ────────────────────────────────────────────────────
  // One unpinned panel at a time, plus the pinned ones (`shell/panelLayout`).
  const [dock, setDock] = useDockState();
  const [main, setMain] = useState<MainView>(HOME);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const center = main.view;
  const guard = useUnsavedGuard();
  const [screenState] = useState(() => new Map<string, unknown>());
  const [teamPageToken, setTeamPageToken] = useState(0);

  // ── Workflow definitions state ────────────────────────────────────────────
  const [wfList, setWfList]           = useState<WorkflowDefinition[]>([]);
  const [wfListLoading, setWfListLoading] = useState(false);
  const [wfListError, setWfListError] = useState<string | null>(null);
  const workflowsSystemFilter = useSystemFilter("workflows");
  // Counts the changes made here that a list of workflows kept elsewhere has to follow.
  const [workflowsToken, setWorkflowsToken] = useState(0);
  const wfListRequestRef = useRef(0);
  const [editingWorkflow, setEditingWorkflow] = useState<EditableWorkflowDefinition | null>(null);
  const [editorLoading, setEditorLoading]     = useState(false);
  // The workflow asked for last: a slower, older fetch must not replace it.
  const [openingWorkflowId, setOpeningWorkflowId] = useState<string | null>(null);
  const workflowRequestRef = useRef<string | null>(null);
  // Counts the workflows shown: a save that ends after its workflow was left
  // must not put it back.
  const workflowSessionRef = useRef(0);
  const [saving, setSaving]           = useState(false);
  const [saveError, setSaveError]     = useState<string | null>(null);
  // Owner and visibility of the open workflow. Kept beside it rather than in
  // it: the editor owns the definition, and visibility is not part of the graph.
  const [wfOwnership, setWfOwnership] = useState<(Ownership & Sharing) | null>(null);
  const wfAccess = useVisibilityDraft(wfOwnership, !!editingWorkflow?.isNew);
  // Which integration the open workflow belongs to (default or copy), if any.
  const [wfIntegration, setWfIntegration] = useState<IntegrationWorkflowFields | null>(null);
  // The workflow being duplicated (dialog open), and what the editor strip says afterwards.
  const [duplicating, setDuplicating] = useState<({ id: string; name: string } & IntegrationWorkflowFields) | null>(null);
  const [editorNotice, setEditorNotice] = useState<string | null>(null);
  // Teams are managed by super admins (all of them) and team admins (their own); members see theirs.
  const me = useCurrentUser();
  const canManageTeams = isSuperAdmin(me) || isTeamAdmin(me);
  const canSeeTeams = canManageTeams || !!me?.team;
  const approvalsHidden = me?.approvals === "none";
  const chatAvailability = useChatAvailable();
  const chatAvailable = chatAvailability.available === true;
  /** Panels the user does not have. */
  const missingPanels = useMemo(() => new Set<PanelId>([
    ...(canSeeTeams ? [] : ["teams" as const]), ...(approvalsHidden ? ["approvals" as const] : []),
    ...(chatAvailable ? [] : ["chat" as const]),
  ]), [canSeeTeams, approvalsHidden, chatAvailable]);
  /** Those without an icon: members open their team from the team tag. */
  const hiddenIcons = useMemo(
    () => new Set<PanelId>([...missingPanels, ...(canManageTeams ? [] : ["teams" as const])]),
    [missingPanels, canManageTeams],
  );
  /** The panel used last, of those the user has: a pinned one can be taken away. */
  const active = activePanel({ ...dock, open: dock.open.filter((id) => !missingPanels.has(id)) });
  // Users and the login script: super admins only, in the centre pane.
  const [adminTab, setAdminTab] = useState<AdminTab>("users");
  const openAdmin = (tab: AdminTab) => show({ view: "admin", owner: null }, () => setAdminTab(tab));
  // The gbrain and Sentry icons open their Administration tab; a second click
  // on the one already showing closes it again.
  const adminOpenAt = (tab: AdminTab) => isShowing<CenterViewName, AdminTab>(center, "admin", tab, adminTab);
  const toggleAdmin = (tab: AdminTab) => {
    if (toggledCenter<CenterViewName, AdminTab>(center, "admin", tab, adminTab) === null) goHome();
    else openAdmin(tab);
  };
  // GitHub sends the browser back to `#github-setup-<status>` after an install.
  const [githubSetup, setGitHubSetup] = useState<GitHubSetupStatus | null>(null);
  useGitHubSetupDeepLink((status: GitHubSetupStatus) => {
    setGitHubSetup(status);
    openAdmin("github");
  });

  // ── Script library state ──────────────────────────────────────────────────
  const [scriptDraft, setScriptDraft] = useState<ScriptDraft | null>(null);
  // Bumped after a save so the library panel refetches its list.
  const [libraryToken, setLibraryToken] = useState(0);

  // ── Events state ──────────────────────────────────────────────────────────
  const [eventDraft, setEventDraft] = useState<EventDraft | null>(null);
  // Bumped after a save so the events panel refetches its list.
  const [eventsToken, setEventsToken] = useState(0);

  // ── Held-deletion state ───────────────────────────────────────────────────
  // The queue row itself is the starting point for the centre pane, which
  // re-reads the case: a row can be minutes stale, and a case decided from a
  // run or from Slack must not offer buttons that will fail.
  const [approvalCase, setApprovalCase] = useState<ApprovalCaseSummary | null>(null);
  // Bumped after a decision made in the centre pane so the queue refetches.
  const [approvalsToken, setApprovalsToken] = useState(0);

  // ── Agent / datasource state ──────────────────────────────────────────────
  // null inside the wrapper means "a new one"; the wrapper itself being null
  // means the centre pane is not editing that kind of resource at all.
  const [agentTarget, setAgentTarget] = useState<{ agent: AgentDefinition | null } | null>(null);
  const [agentsToken, setAgentsToken] = useState(0);
  // Connecting a machine: the help dialog, then number matching. Held here
  // rather than in the Runners panel so `#approve-runner` works with it closed.
  const [runnerDialog, setRunnerDialog] = useState<"connect" | "approve" | null>(null);
  const [runnersToken, setRunnersToken] = useState(0);
  // The machine whose configuration the centre pane shows.
  const [runtimeId, setRuntimeId] = useState<string | null>(null);
  // The chat the centre pane shows, the earlier one, or the workflow whose draft it shows.
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [earlierChatId, setEarlierChatId] = useState<string | null>(null);
  const [draftId, setDraftId] = useState<string | null>(null);
  // The chat begun last, whose first message was just sent.
  const [begunId, setBegunId] = useState<string | null>(null);
  // Counts the empty chats: New on one of them puts the cursor there again.
  const [newChatToken, setNewChatToken] = useState(0);
  // An app (Immich) that sent its admin here to be connected.
  const [connectApp, setConnectApp] = useState<ConnectAppLink | null>(null);
  const [dsTarget, setDsTarget] = useState<{ datasource: DataSourceDefinition | null } | null>(null);
  const [dsToken, setDsToken] = useState(0);

  // ── Opening a resource in the centre editor ───────────────────────────────
  // The dock panels list summaries, so the id a row hands over is all we have.
  // The full definition is fetched before the editor is rendered: every editor
  // saves with a whole-document PUT, and one mounted on a summary would write
  // back the fields the summary left out as empty.
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  // The most recently requested row. Two quick clicks race, and the slower
  // fetch must not be the one that decides what the editor shows.
  const openRequestRef = useRef<string | null>(null);

  const openResource = useCallback(
    async <T,>(id: string, fetchOne: (id: string) => Promise<T>, apply: (item: T) => void) => {
      openRequestRef.current = id;
      setOpeningId(id);
      setOpenError(null);
      try {
        const item = await fetchOne(id);
        if (openRequestRef.current !== id) return;
        apply(item);
      } catch (err) {
        if (openRequestRef.current !== id) return;
        // Deliberately no fall back to the summary: editing partial data and
        // saving it would quietly erase whatever the summary omitted.
        setOpenError(err instanceof Error ? err.message : "Failed to load");
      } finally {
        if (openRequestRef.current === id) setOpeningId(null);
      }
    },
    [],
  );

  // track which IDs haven't been POSTed yet (created in-session)
  const newIdsRef = useRef<Set<string>>(new Set());

  // ── Navigation ────────────────────────────────────────────────────────────
  // Everything that replaces the main area goes through `guard`, so unsaved
  // edits are asked about first, and starts from cleared targets, so nothing
  // of the view being left is picked up again later.

  function clearTargets() {
    openRequestRef.current = null;
    workflowRequestRef.current = null;
    workflowSessionRef.current += 1;
    setOpeningId(null);
    setOpenError(null);
    setSelectedRunId(null);
    setFactoryId(null);
    setRuntimeId(null);
    setSessionId(null);
    setBegunId(null);
    setEarlierChatId(null);
    setDraftId(null);
    setApprovalCase(null);
    setScriptDraft(null);
    setEventDraft(null);
    setAgentTarget(null);
    setDsTarget(null);
    setEditingWorkflow(null);
    setOpeningWorkflowId(null);
    setEditorLoading(false);
    setWfOwnership(null);
    setWfIntegration(null);
    setEditorNotice(null);
    setSaveError(null);
  }

  /** The current view as a place to come back to; null for something never saved. */
  function currentEntry(): HistoryEntry | null {
    const entry = (label: string, item: HistoryEntry["item"]) => ({ main, label, item });
    switch (center) {
      case null: return { main: { view: null, owner: active }, label: active ? PANEL_META[active].label : "Overview", item: null };
      case "run": return selectedRunId ? entry(selectedRun?.workflow_name || "run", { kind: "run", id: selectedRunId }) : null;
      case "workflow": return editingWorkflow && !editingWorkflow.isNew
        ? entry(editingWorkflow.name, { kind: "workflow", id: editingWorkflow.id }) : null;
      case "agent": return agentTarget?.agent ? entry(agentTarget.agent.name || agentTarget.agent.id, { kind: "agent", id: agentTarget.agent.id }) : null;
      case "datasource": return dsTarget?.datasource
        ? entry(dsTarget.datasource.name || dsTarget.datasource.id, { kind: "datasource", id: dsTarget.datasource.id }) : null;
      case "event": return eventDraft?.id ? entry(eventDraft.name || eventDraft.id, { kind: "event", id: eventDraft.id }) : null;
      case "script": return scriptDraft?.id ? entry(scriptDraft.name || scriptDraft.id, { kind: "script", id: scriptDraft.id }) : null;
      case "approval": return approvalCase && entry("approval", { kind: "approval", item: approvalCase });
      case "runtime": return runtimeId ? entry("runtime", { kind: "runtime", id: runtimeId }) : null;
      case "new-chat": return null;
      case "earlier-chat": return earlierChatId ? entry("chat", { kind: "earlier-chat", id: earlierChatId }) : null;
      case "draft": return draftId ? entry("draft", { kind: "draft", id: draftId }) : null;
      case "workflow-runs": return factoryId ? entry("runs", { kind: "workflow-runs", id: factoryId }) : null;
      case "session": return sessionId ? entry("chat", { kind: "session", id: sessionId }) : null;
      case "admin": return entry("Administration", { kind: "admin", tab: adminTab });
      case "brains": return entry("gbrain", { kind: "brains" });
    }
  }

  /** Put `next` into the main area; `load` fills it. The way back is forgotten, unless the view `joins` it or is `swapped` for the current one. */
  function show(next: MainView, load: () => void, { way = "forgotten", dock: change }: {
    way?: "forgotten" | "joins" | "swapped";
    dock?: (dock: DockState<PanelId>) => DockState<PanelId>;
  } = {}) {
    guard(() => {
      const entry = way === "joins" ? currentEntry() : null;
      clearTargets();
      setHistory((prev) => (way === "forgotten" ? [] : [...prev, ...(entry ? [entry] : [])].slice(-MAX_HISTORY)));
      setMain(next);
      if (change) setDock(change);
      load();
    });
  }

  /** The rail's team tag: the page of the user's own team, whichever one the page showed last. */
  function openMyTeam() {
    show(HOME, () => {
      screenState.delete(TEAM_KEY);
      setTeamPageToken((t) => t + 1);
    }, { dock: (d) => openPanelIn(d, "teams") });
  }

  /** Close what is open and show a panel's main screen: the owner's, unless another is given. */
  function goHome(panel: PanelId | null = main.owner) {
    show(HOME, () => {}, { dock: (d) => (panel ? activatePanelIn(d, panel) : d) });
  }

  function goBack() {
    const entry = history[history.length - 1];
    if (!entry) return;
    guard(() => {
      clearTargets();
      setHistory((prev) => prev.slice(0, -1));
      const { owner } = entry.main;
      if (owner) setDock((d) => activatePanelIn(d, owner));
      setMain(entry.main.view ? entry.main : HOME);
      if (entry.item?.kind === "admin") setAdminTab(entry.item.tab);
      else if (entry.item && entry.item.kind !== "brains") loadItem(entry.item);
    });
  }

  /** An editor's own Close button. */
  const closeItem = () => (history.length > 0 ? goBack() : goHome());

  /** Open, close or pin panels; closing the panel something was opened from closes that too. */
  function changeDock(change: (dock: DockState<PanelId>) => DockState<PanelId>) {
    const next = change(dock);
    const opened = next.open.some((id) => !dock.open.includes(id));
    const leaves = center !== null && (main.owner ? !next.open.includes(main.owner) : opened);
    if (leaves) show(HOME, () => {}, { dock: change });
    else setDock(change);
  }
  const togglePanel = (id: PanelId) =>
    changeDock((d) => (d.open.includes(id) ? closePanelIn(d, id) : openPanelIn(d, id)));
  const closePanel = (id: PanelId) => changeDock((d) => closePanelIn(d, id));
  const openPanel = (id: PanelId) => changeDock((d) => openPanelIn(d, id));

  function isOpenItem(item: ItemRef): boolean {
    if (item.kind !== center) return false;
    switch (item.kind) {
      case "run": return selectedRunId === item.id;
      case "workflow": return editingWorkflow?.id === item.id;
      case "agent": return agentTarget?.agent?.id === item.id;
      case "datasource": return dsTarget?.datasource?.id === item.id;
      case "event": return eventDraft?.id === item.id;
      case "script": return scriptDraft?.id === item.id;
      case "runtime": return runtimeId === item.id;
      case "draft": return draftId === item.id;
      case "earlier-chat": return earlierChatId === item.id;
      case "session": return sessionId === item.id;
      case "workflow-runs": return factoryId === item.id;
      case "approval": return approvalCase?.id === item.item.id;
    }
  }

  function loadItem(item: ItemRef) {
    switch (item.kind) {
      case "run": setSelectedRunId(item.id); break;
      case "runtime": setRuntimeId(item.id); break;
      case "draft": setDraftId(item.id); break;
      case "earlier-chat": setEarlierChatId(item.id); break;
      case "session": setSessionId(item.id); break;
      case "workflow-runs": setFactoryId(item.id); break;
      case "approval": setApprovalCase(item.item); break;
      case "workflow": void loadWorkflow(item.id); break;
      case "agent": void openResource(item.id, getAgent, (agent) => setAgentTarget({ agent })); break;
      case "datasource": void openResource(item.id, getDatasource, (datasource) => setDsTarget({ datasource })); break;
      case "event": void openResource(item.id, getEvent, (event) => setEventDraft(eventToDraft(event))); break;
      case "script":
        void openResource(item.id, getScript, (script) =>
          setScriptDraft({
            id: script.id,
            name: script.name,
            description: script.description ?? "",
            code: script.code,
            ...ownershipOf(script),
          }),
        );
        break;
    }
  }

  /** The editor is no place for the workflow of the chat: its runs are what there is to see. */
  const placeOf = (item: ItemRef): ItemRef =>
    (item.kind === "workflow" && isChatWork(item.id) ? { kind: "workflow-runs", id: item.id } : item);

  /** A row picked in `panel`: replaces what is open, with nothing to go back to. */
  function selectItem(picked: ItemRef, panel: PanelId) {
    const item = placeOf(picked);
    if (isOpenItem(item)) return;
    show({ view: item.kind, owner: panel }, () => loadItem(item), { dock: (d) => activatePanelIn(d, panel) });
  }

  /** Opened from a main screen or from another item: Back returns there. */
  function openItem(picked: ItemRef) {
    const item = placeOf(picked);
    if (isOpenItem(item)) return;
    show({ view: item.kind, owner: center === null ? active : main.owner }, () => loadItem(item), { way: "joins" });
  }

  /** From a workflow's editor to its runs, or back: the same workflow, so no step on the way back. */
  function switchWorkflowView(kind: "workflow" | "workflow-runs", id: string) {
    show({ view: kind, owner: main.owner }, () => loadItem({ kind, id }), { way: "swapped" });
  }

  /** A blank editor, next to the panel that lists what it creates. */
  function openNew(view: CenterViewName, panel: PanelId, load: () => void) {
    show({ view, owner: panel }, load, { dock: (d) => openPanelIn(d, panel) });
  }

  function newItem(kind: NewKind) {
    switch (kind) {
      case "chat": openNew("new-chat", "chat", () => setNewChatToken((t) => t + 1)); break;
      case "run": setShowModal(true); break;
      case "workflow": openNew("workflow", "workflows", () => startWorkflow(newWorkflowDraft(`workflow-${Date.now()}`))); break;
      case "auto-workflow": openNew("workflow", "workflows", () => startWorkflow(newWorkflowDraft(`workflow-${Date.now()}`, "auto"))); break;
      case "agent": openNew("agent", "agents", () => setAgentTarget({ agent: null })); break;
      case "datasource": openNew("datasource", "datasources", () => setDsTarget({ datasource: null })); break;
      case "event": openNew("event", "events", () => setEventDraft(emptyEventDraft)); break;
      case "script": openNew("script", "library", () => setScriptDraft({ id: null, name: "", description: "", code: "" })); break;
    }
  }

  function startWorkflow(workflow: EditableWorkflowDefinition) {
    newIdsRef.current.add(workflow.id);
    setEditingWorkflow(workflow);
  }

  // ── Held deletions ────────────────────────────────────────────────────────

  const handleApprovalDecided = useCallback((updated: ApprovalCaseSummary) => {
    // Another case may have been opened before the answer came.
    setApprovalCase((prev) => (prev?.id === updated.id ? updated : prev));
    // The queue and the rail badge both counted this case as open a moment
    // ago; neither watches the centre pane, so tell them.
    setApprovalsToken((t) => t + 1);
  }, []);

  // `<UI>/#run=<id>` (carrier's Slack decision messages link here) opens that run.
  useRunDeepLink((runId) => {
    show({ view: "run", owner: "runs" }, () => setSelectedRunId(runId), { dock: (d) => openPanelIn(d, "runs") });
  });

  // `<UI>/#session=<id>` and `<UI>/#workflow-runs=<id>` are the addresses of what stays open.
  const openPanelScreen = (panel: PanelId) => show(HOME, () => {}, { dock: (d) => openPanelIn(d, panel) });
  const openChatList = () => openPanelScreen("chat");
  const addressed: AddressedItem | null = center === "session" && sessionId ? { kind: "session", id: sessionId }
    : center === "workflow-runs" && factoryId ? { kind: "workflow-runs", id: factoryId } : null;
  const panelOf = (kind: AddressedItem["kind"]) => (kind === "session" ? "chat" : "runs");
  useItemAddress(addressed, {
    onOpen: (item) => show({ view: item.kind, owner: panelOf(item.kind) }, () => loadItem(item), { dock: (d) => openPanelIn(d, panelOf(item.kind)) }),
    onLeave: (kind) => openPanelScreen(panelOf(kind)),
  });

  const pendingApprovals = waitingForPerson
    .filter((run) => effectiveStatus(run) === "waiting_approval" && !hiddenWorkflows.has(run.workflow_id)).length;

  // What waits for this user is counted server-side, not derived from the runs this
  // tab happens to be watching: a case an agent's tool call opened belongs to
  // no run in the list, and one from another user's run belongs to no run this
  // tab has ever loaded. Both still need somebody to answer them.
  const [waitingForMe, setWaitingForMe] = useState(0);
  const approvalsOpen = dock.open.includes("approvals");
  useEffect(() => {
    if (approvalsHidden) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const count = await countPendingApprovals();
        if (!cancelled) setWaitingForMe(count);
      } catch {
        // silent — the rail draws without a badge rather than not at all
      }
    };
    poll();
    // Faster while the panel is open, because the badge and the list are then
    // the same information and must not visibly disagree.
    const timer = setInterval(poll, approvalsOpen ? 15_000 : 60_000);
    return () => { cancelled = true; clearInterval(timer); };
    // pendingApprovals is a dependency, not a coincidence: a run leaving
    // waiting_approval is the moment a held deletion was just answered, so the
    // badge refreshes then instead of on the next tick of the timer.
    // approvalsToken is the same moment reached the other way — a case
    // answered in the centre pane, which no run in this list reports.
  }, [approvalsOpen, approvalsHidden, pendingApprovals, approvalsToken]);

  // ── Load workflow list ────────────────────────────────────────────────────
  const { includeSystem: includeSystemWorkflows } = workflowsSystemFilter;
  const loadWorkflowList = useCallback(async (): Promise<WorkflowDefinition[]> => {
    const current = ++wfListRequestRef.current;
    setWfListLoading(true);
    try {
      const list = await fetchWorkflows(null, { includeSystem: includeSystemWorkflows });
      // Read anew because something changed here: a list kept elsewhere follows.
      setWorkflowsToken((t) => t + 1);
      // The toggle was pressed again meanwhile: the newer answer is the list.
      if (wfListRequestRef.current === current) setWfList(list);
      return list;
    } catch {
      // silent — backend may not be running
      return [];
    } finally {
      if (wfListRequestRef.current === current) setWfListLoading(false);
    }
  }, [includeSystemWorkflows]);

  const workflowsOpen = dock.open.includes("workflows");
  useEffect(() => {
    if (workflowsOpen) void loadWorkflowList();
  }, [workflowsOpen, loadWorkflowList]);

  // ── Open workflow in editor ───────────────────────────────────────────────
  async function loadWorkflow(id: string) {
    workflowRequestRef.current = id;
    const current = () => workflowRequestRef.current === id;
    setOpeningWorkflowId(id);
    setEditorLoading(true);

    // The list endpoint (registry) has the authoritative readonly flag. It is
    // not loaded yet when a workflow is opened from another panel.
    const list = wfList.length > 0 ? wfList : await loadWorkflowList();
    const listItem = list.find((w) => w.id === id);

    try {
      const full = await getWorkflowDefinition(id);
      if (!current()) return;
      setEditingWorkflow(toEditable({
        ...full,
        // Prefer the list's readonly over the GET response — the registry
        // is the source of truth, the file backend can stamp readonly=true
        // on everything in some configurations. Someone else's workflow is
        // read-only too: the backend would refuse the save.
        readonly: (listItem?.readonly ?? full.readonly) || !canEdit(full),
      }));
      setWfOwnership(ownershipOf(full));
      setWfIntegration(integrationFieldsOf(full));
    } catch {
      if (current() && listItem) {
        setEditingWorkflow(toEditable({
          id: listItem.id,
          name: listItem.name,
          description: listItem.description,
          readonly: listItem.readonly || !canEdit(listItem),
          steps: listItem.steps as unknown as Array<Record<string, unknown>>,
        }));
        setWfOwnership(ownershipOf(listItem));
        setWfIntegration(integrationFieldsOf(listItem));
      }
    } finally {
      if (current()) {
        setEditorLoading(false);
        setOpeningWorkflowId(null);
      }
    }
  }

  // ── Save (create or update) ───────────────────────────────────────────────
  const handleSaveWorkflow = useCallback(async (updated: EditableWorkflowDefinition) => {
    // An integration's workflow is seen by that integration's admins only, and
    // a repository's workflow gets the repository's visibility: neither is the
    // user's to change, so none is sent.
    const fixedScope = !!wfIntegration?.integration || (!updated.isNew && !!wfOwnership?.source);
    const accessPayload = fixedScope ? {} : wfAccess.payload;
    if (!fixedScope && wfAccess.missingTeam) {
      setSaveError("Choose the team this workflow belongs to.");
      return;
    }
    const session = workflowSessionRef.current;
    const stillOpen = () => workflowSessionRef.current === session;
    setSaving(true);
    setSaveError(null);
    try {
      const payload = editableToApiPayload(updated);
      if (updated.isNew) {
        const created = ownershipOf(await createWorkflowDefinition({ ...payload, ...wfAccess.payload }));
        newIdsRef.current.delete(updated.id);
        if (stillOpen()) setWfOwnership(created);
        // Reload list — the new workflow should now appear
        await loadWorkflowList();
        if (stillOpen()) setEditingWorkflow({ ...updated, isNew: false });
      } else {
        // Send all of `payload` rather than hand-picking: PUT replaces the
        // whole definition, so a field left out here is a feature silently
        // switched off, or an edit in YAML mode silently ignored. Only
        // `enabled` stays out: the list's toggle owns it.
        // The limit can also be changed in the Concurrency panel meanwhile, so
        // only a change made here is sent.
        const { id: _id, enabled: _enabled, max_concurrency: _limit, ...definition } = payload;
        const limit = updated.max_concurrency ?? null;
        const limitChange = limit === (editingWorkflow?.max_concurrency ?? null) ? {} : { max_concurrency: limit };
        const saved = await updateWorkflowDefinition(updated.id, { ...definition, ...limitChange, ...accessPayload });
        const stored = ownershipOf(saved);
        if (stillOpen()) setWfOwnership(stored);
        // Refresh list name/description (and the private badge)
        setWfList((prev) =>
          prev.map((w) =>
            w.id === updated.id
              ? { ...w, name: updated.name, description: updated.description ?? "", ...stored }
              : w,
          ),
        );
        if (stillOpen()) setEditingWorkflow({ ...updated, isNew: false });
      }
    } catch (err) {
      // A read-write repository's workflow is committed first: say why git refused.
      if (stillOpen()) setSaveError(sourceSaveErrorMessage(err, updated.isNew ? null : wfOwnership?.source, "Save failed"));
    } finally {
      setSaving(false);
    }
  }, [loadWorkflowList, wfAccess.payload, wfAccess.missingTeam, wfIntegration, wfOwnership, editingWorkflow?.max_concurrency]);

  // ── Enable / disable workflow ─────────────────────────────────────────────
  // The card flips immediately and rolls back if the PUT fails, matching how the
  // rest of this panel behaves. The server is the enforcer either way: a disabled
  // workflow refuses every trigger and every manual start with a 409.
  const handleToggleWorkflowEnabled = useCallback(async (id: string) => {
    const current = wfList.find((w) => w.id === id);
    if (!current) return;
    const next = current.enabled === false;
    setWfList((prev) => prev.map((w) => (w.id === id ? { ...w, enabled: next } : w)));
    try {
      await setWorkflowEnabled(id, next);
    } catch (err) {
      console.error("Enable/disable failed:", err);
      setWfList((prev) =>
        prev.map((w) => (w.id === id ? { ...w, enabled: !next } : w)),
      );
    }
  }, [wfList]);

  // ── Star a workflow ───────────────────────────────────────────────────────
  // Flips at once and back if the backend refuses, like the toggle above.
  const handleToggleStar = async (id: string) => {
    const starred = !wfList.find((w) => w.id === id)?.starred;
    const mark = (value: boolean) => setWfList((prev) => prev.map((w) => (w.id === id ? { ...w, starred: value } : w)));
    setWfListError(null);
    mark(starred);
    try {
      await setWorkflowStar(id, starred);
      setWorkflowsToken((t) => t + 1);
    } catch (err) {
      mark(!starred);
      setWfListError(err instanceof Error ? err.message : "The star could not be saved");
    }
  };

  // ── Delete workflow ───────────────────────────────────────────────────────
  const handleDeleteWorkflow = async (id: string) => {
    try {
      // Only call API if it was ever saved
      if (!newIdsRef.current.has(id)) {
        await deleteWorkflowDefinition(id);
      }
      setWfList((prev) => prev.filter((w) => w.id !== id));
      setWorkflowsToken((t) => t + 1);
      if (center === "workflow" && editingWorkflow?.id === id) {
        // Its edits went with it: nothing to ask about.
        clearTargets();
        setHistory([]);
        setMain(HOME);
      }
    } catch (err) {
      // Show inline error — don't crash
      console.error("Delete failed:", err);
    }
  };

  // ── Duplicate workflow ────────────────────────────────────────────────────
  // The copy opens at once, and the strip above the editor says it is off.
  const handleDuplicated = async (copy: { id: string; name: string }) => {
    setDuplicating(null);
    await loadWorkflowList();
    show(
      { view: "workflow", owner: dock.open.includes("workflows") ? "workflows" : main.owner },
      () => void loadWorkflow(copy.id).then(() => {
        setEditorNotice(`Copy "${copy.name}" created. It starts disabled: enable it when it is ready.`);
      }),
    );
  };

  // ── Saved items ───────────────────────────────────────────────────────────
  // A save can end after its item was left for another one, or for another new
  // one, which has no id to tell it by. So each handler gets what the editor was
  // showing when the save began, and only updates the main area if that is still
  // there. The list is refreshed either way.
  const handleScriptSaved = (saved: ScriptDraft, script: ScriptDefinition) => {
    // A brand-new script gains an id — keep editing the same document.
    // Ownership too: a new script comes back with its owner and visibility.
    setScriptDraft((prev) => (prev === saved ? {
      id: script.id, name: script.name, description: script.description ?? "", code: script.code, ...ownershipOf(script),
    } : prev));
    setLibraryToken((t) => t + 1);
  };

  // ── Agents ────────────────────────────────────────────────────────────────
  const handleAgentSaved = (saved: { agent: AgentDefinition | null }, agent: AgentDefinition) => {
    // Adopt what came back so a second Save updates it instead of re-creating.
    setAgentTarget((prev) => (prev === saved && prev.agent === null ? { agent } : prev));
    setAgentsToken((t) => t + 1);
  };

  // ── Runners ───────────────────────────────────────────────────────────────
  useApproveRunnerDeepLink(() => {
    setRunnerDialog("approve");
    openPanel("runners");
  });

  useConnectAppDeepLink(setConnectApp);

  // ── Datasources ───────────────────────────────────────────────────────────
  const handleDatasourceSaved = (saved: { datasource: DataSourceDefinition | null }, datasource: DataSourceDefinition) => {
    setDsTarget((prev) => (prev === saved && prev.datasource === null ? { datasource } : prev));
    setDsToken((t) => t + 1);
  };

  const handleEventSaved = (saved: EventDraft, event: EventDefinition) => {
    // A create hands back the stored event: adopt it so the next Save updates
    // that event instead of trying to create it a second time. One that already
    // had an id keeps its draft, so an edit in progress is not rewound.
    setEventDraft((prev) => (prev === saved && prev.id === null ? eventToDraft(event) : prev));
    setEventsToken((t) => t + 1);
  };

  // ── Panels ────────────────────────────────────────────────────────────────
  function renderPanel(id: PanelId) {
    switch (id) {
      case "chat":
        return (
          <ChatsPanel key={id} me={chatAvailability.capabilities?.user_id ?? null} selectedId={sessionId} earlierId={earlierChatId} onClose={() => closePanel(id)}
            onNew={() => newItem("chat")}
            onOpen={(openId) => selectItem({ kind: "session", id: openId }, id)}
            onOpenEarlier={(threadId) => selectItem({ kind: "earlier-chat", id: threadId }, id)}
            onOpenDraft={(workflowId) => selectItem({ kind: "draft", id: workflowId }, id)} />
        );
      case "runs":
        return (
          <RunsPanel
            key={id}
            selectedId={factoryId ?? selectedRun?.workflow_id ?? editingWorkflow?.id ?? null}
            hiddenIds={hiddenWorkflows}
            systemFilter={runsSystemFilter}
            waitingForPerson={waitingForPerson}
            changed={workflowsToken}
            onOpen={(workflowId) => selectItem({ kind: "workflow-runs", id: workflowId }, id)}
            onNew={() => newItem("run")}
            onClose={() => closePanel(id)}
          />
        );
      case "workflows":
        return (
          <WorkflowsPanel
            key={id}
            workflows={visibleWorkflows(wfList, me).filter((wf) => !isChatWork(wf.id))}
            loading={wfListLoading}
            selectedId={editingWorkflow?.id ?? null}
            openingId={openingWorkflowId}
            hiddenIds={hiddenWorkflows}
            onClose={() => closePanel(id)}
            onNew={() => newItem("workflow")}
            onOpen={(workflowId) => selectItem({ kind: "workflow", id: workflowId }, id)}
            onDelete={(workflowId) => void handleDeleteWorkflow(workflowId)}
            onToggleHidden={toggleHiddenWorkflow}
            onToggleEnabled={(workflowId) => void handleToggleWorkflowEnabled(workflowId)}
            onDuplicate={setDuplicating}
            onToggleStar={(workflowId) => void handleToggleStar(workflowId)}
            systemFilter={workflowsSystemFilter}
            error={wfListError}
          />
        );
      case "approvals":
        return (
          <ApprovalsPanel
            key={id}
            onClose={() => closePanel(id)}
            onOpen={(item) => selectItem({ kind: "approval", item }, id)}
            selectedId={approvalCase?.id ?? null}
            onOpenRun={(runId) => selectItem({ kind: "run", id: runId }, id)}
            selectedRunId={selectedRunId}
            reloadToken={pendingApprovals + approvalsToken}
          />
        );
      case "agents":
        return (
          <AgentsPanel
            key={id}
            onClose={() => closePanel(id)}
            onOpen={(agentId) => selectItem({ kind: "agent", id: agentId }, id)}
            onNew={() => newItem("agent")}
            selectedId={(center === "agent" ? openingId : null) ?? agentTarget?.agent?.id ?? null}
            reloadToken={agentsToken}
          />
        );
      case "runners":
        return (
          <RuntimesPanel
            key={id}
            onClose={() => closePanel(id)}
            onConnect={() => setRunnerDialog("connect")}
            onOpen={(runnerId) => selectItem({ kind: "runtime", id: runnerId }, id)}
            selectedId={center === "runtime" ? runtimeId : null}
            reloadToken={runnersToken}
          />
        );
      case "pools":
        return <PoolsPanel key={id} onClose={() => closePanel(id)} reloadToken={agentsToken} />;
      case "concurrency":
        return (
          <LimitsPanel
            key={id}
            onClose={() => closePanel(id)}
            onOpenRun={(runId) => selectItem({ kind: "run", id: runId }, id)}
            onOpenWorkflow={(workflowId) => selectItem({ kind: "workflow", id: workflowId }, id)}
            onOpenAgent={(agentId) => selectItem({ kind: "agent", id: agentId }, id)}
            onOpenRuntime={(runnerId) => selectItem({ kind: "runtime", id: runnerId }, id)}
          />
        );
      case "datasources":
        return (
          <DatasourcesPanel
            key={id}
            onClose={() => closePanel(id)}
            onOpen={(sourceId) => selectItem({ kind: "datasource", id: sourceId }, id)}
            onNew={() => newItem("datasource")}
            selectedId={(center === "datasource" ? openingId : null) ?? dsTarget?.datasource?.id ?? null}
            reloadToken={dsToken}
          />
        );
      case "events":
        return (
          <EventsPanel
            key={id}
            onClose={() => closePanel(id)}
            onOpen={(eventId) => selectItem({ kind: "event", id: eventId }, id)}
            onNew={() => newItem("event")}
            selectedId={(center === "event" ? openingId : null) ?? eventDraft?.id ?? null}
            reloadToken={eventsToken}
          />
        );
      case "teams":
        return <TeamsPanel key={id} me={me} onClose={() => closePanel(id)} onOpenAdmin={openAdmin} />;
      case "library":
        return (
          <LibraryPanel
            key={id}
            onClose={() => closePanel(id)}
            onOpen={(scriptId) => selectItem({ kind: "script", id: scriptId }, id)}
            onNew={() => newItem("script")}
            selectedId={(center === "script" ? openingId : null) ?? scriptDraft?.id ?? null}
            reloadToken={libraryToken}
          />
        );
    }
  }

  // ── Centre pane ───────────────────────────────────────────────────────────
  // Also what an item that is not there (yet) leaves to show.
  const homeScreen = <PanelScreen key={teamPageToken} panel={active} />;

  function renderCenter() {
    if (center === "run") {
      if (!selectedRun) {
        return (
          <div className="flex-1 flex items-center justify-center px-6 text-sm text-slate-500">
            {selectedRunError !== undefined
              ? <p role="alert" className="text-red-400">{selectedRunError instanceof Error ? selectedRunError.message : "The run could not be loaded"}</p>
              : <Loader2 className="w-5 h-5 animate-spin" aria-label="Loading" />}
          </div>
        );
      }
      return (
        <div className="flex-1 overflow-hidden px-6 py-5">
          <WorkflowDetailErrorBoundary key={selectedRun.id}>
            <WorkflowDetail key={selectedRun.id} run={selectedRun} onUpdate={() => void refreshSelectedRun()}
              onRefresh={() => void refreshSelectedRun()} />
          </WorkflowDetailErrorBoundary>
        </div>
      );
    }
    if (center === "workflow-runs" && factoryId) {
      return (
        <WorkflowRunsScreen key={factoryId} workflowId={factoryId}
          onOpenRun={(runId) => openItem({ kind: "run", id: runId })}
          onEdit={isChatWork(factoryId) ? undefined : () => switchWorkflowView("workflow", factoryId)}
          onList={() => openPanelScreen("runs")} />
      );
    }
    if (center === "admin" && isSuperAdmin(me)) {
      return <AdminView me={me} tab={adminTab} onTabChange={(tab) => guard(() => setAdminTab(tab))} onClose={closeItem} githubSetup={githubSetup}
        onOpenWorkflow={(workflowId) => openItem({ kind: "workflow", id: workflowId })} />;
    }
    if (center === "runtime" && runtimeId) {
      return (
        <RuntimeConfig key={runtimeId} runnerId={runtimeId} onClose={closeItem}
          onOpenAgent={(agentId) => openItem({ kind: "agent", id: agentId })}
          onChanged={() => { setRunnersToken((t) => t + 1); setAgentsToken((t) => t + 1); }} />
      );
    }
    if (center === "new-chat") {
      return (
        <NewChatScreen key={newChatToken} availability={chatAvailability} onBack={openChatList}
          onBegun={(id) => show({ view: "session", owner: main.owner }, () => { setSessionId(id); setBegunId(id); })} />
      );
    }
    if (center === "session" && sessionId) {
      return (
        <ChatScreen key={sessionId} sessionId={sessionId} availability={chatAvailability} isNew={sessionId === begunId}
          onBack={openChatList} onPublished={() => void loadWorkflowList()} />
      );
    }
    if (center === "earlier-chat" && earlierChatId) {
      return <EarlierChatScreen key={earlierChatId} threadId={earlierChatId} availability={chatAvailability} onBack={openChatList} />;
    }
    if (center === "draft" && draftId) {
      return <DraftScreen key={draftId} workflowId={draftId} hasChat={chatAvailable} onPublished={() => void loadWorkflowList()} />;
    }
    if (center === "brains") {
      return <BrainsView onClose={closeItem} />;
    }
    if (center === "approval") {
      return approvalCase ? (
        <ApprovalDetail
          key={approvalCase.id}
          caseItem={approvalCase}
          onDecided={handleApprovalDecided}
          onClose={closeItem}
          onOpenWorkflow={(workflowId) => openItem({ kind: "workflow", id: workflowId })}
          onOpenRun={(runId) => openItem({ kind: "run", id: runId })}
        />
      ) : homeScreen;
    }
    if (center === "workflow") {
      if (editorLoading) {
        return (
          <div className="flex-1 flex items-center justify-center gap-3 text-slate-500">
            <Loader2 className="w-5 h-5 animate-spin" />
            <span className="text-sm">Loading workflow…</span>
          </div>
        );
      }
      return editingWorkflow ? (
        <div className="flex-1 flex flex-col overflow-hidden">
          {!editingWorkflow.isNew && (
            <WorkflowDraftNotice workflowId={editingWorkflow.id} onOpen={() => openItem({ kind: "draft", id: editingWorkflow.id })} />
          )}
          {!editingWorkflow.isNew && (
            <WorkflowIntegrationBar
              workflow={{ id: editingWorkflow.id, name: editingWorkflow.name, ...wfIntegration }}
              notice={editorNotice}
              source={wfOwnership?.source}
              onDuplicate={() => setDuplicating({ id: editingWorkflow.id, name: editingWorkflow.name, ...wfIntegration })}
            >
              <WorkflowViewSwitch view="edit" onSwitch={() => switchWorkflowView("workflow-runs", editingWorkflow.id)} />
            </WorkflowIntegrationBar>
          )}
          {wfIntegration?.integration ? (
            <div className="px-4 py-2 border-b border-slate-800 bg-slate-900/40 shrink-0">
              <IntegrationAccessNote integration={wfIntegration.integration} />
            </div>
          ) : wfAccess.supported && (
            <div className="px-4 py-2 border-b border-slate-800 bg-slate-900/40 shrink-0">
              <AccessSection resource={wfOwnership} isNew={!!editingWorkflow.isNew} draft={wfAccess} kind="workflow" />
              {!editingWorkflow.isNew && wfOwnership && (
                <div className="mt-2">
                  <ResourceGrants
                    key={editingWorkflow.id}
                    kind="workflow"
                    resource={{ ...wfOwnership, id: editingWorkflow.id }}
                  />
                </div>
              )}
            </div>
          )}
          <div className="flex-1 min-h-0 flex flex-col">
            {/* Pickers inside the editor only offer what this workflow's scope may use. */}
            <UsageScopeProvider scope={wfAccess.scope && { ...wfAccess.scope, workflowId: editingWorkflow.isNew ? null : editingWorkflow.id }}>
              <WorkflowEditor
                key={editingWorkflow.id}
                workflow={editingWorkflow}
                onSave={handleSaveWorkflow}
                onCancel={closeItem}
                saving={saving}
                saveError={saveError}
                readonly={editingWorkflow.readonly}
              />
            </UsageScopeProvider>
          </div>
        </div>
      ) : homeScreen;
    }
    // A resource editor waits for its full definition, and says so if the fetch
    // failed rather than opening on partial data.
    if (center === "agent" || center === "datasource" || center === "event" || center === "script") {
      if (openingId) {
        return (
          <div className="flex-1 flex items-center justify-center gap-3 text-slate-500">
            <Loader2 className="w-5 h-5 animate-spin" />
            <span className="text-sm">Loading…</span>
          </div>
        );
      }
      if (openError) {
        return (
          <div className="flex-1 flex flex-col items-center justify-center gap-2 px-6 text-center">
            <p className="text-sm font-medium text-red-400">Could not open this item</p>
            <p className="text-xs font-mono text-slate-500">{openError}</p>
          </div>
        );
      }
    }
    if (center === "agent" && agentTarget) {
      return (
        <AgentEditor
          key={agentTarget.agent?.id ?? "new-agent"}
          agent={agentTarget.agent}
          onSave={(agent) => handleAgentSaved(agentTarget, agent)}
          onClose={closeItem}
        />
      );
    }
    if (center === "datasource" && dsTarget) {
      return (
        <DatasourceEditor
          key={dsTarget.datasource?.id ?? "new-datasource"}
          datasource={dsTarget.datasource}
          onSave={(datasource) => handleDatasourceSaved(dsTarget, datasource)}
          onClose={closeItem}
        />
      );
    }
    if (center === "event" && eventDraft) {
      return (
        <EventEditor
          key={eventDraft.id ?? "new-event"}
          draft={eventDraft}
          onSaved={(event) => handleEventSaved(eventDraft, event)}
          onClose={closeItem}
        />
      );
    }
    if (center === "script" && scriptDraft) {
      return (
        <ScriptEditor
          key={scriptDraft.id ?? "new-script"}
          draft={scriptDraft}
          onSaved={(script) => handleScriptSaved(scriptDraft, script)}
          onClose={closeItem}
        />
      );
    }
    return homeScreen;
  }

  // ── Shell ─────────────────────────────────────────────────────────────────
  // The visibility picker above the workflow editor saves with the workflow.
  const storedVisibility = editingWorkflow?.isNew ? "private" : wfOwnership?.visibility ?? "public";
  useUnsavedFlag(center === "workflow" && !!editingWorkflow && wfAccess.supported
    && (wfAccess.visibility !== storedVisibility || wfAccess.teamId !== (wfOwnership?.team_id ?? "")));

  const shownPanels = useMemo(
    () => PANEL_ORDER.filter((id) => dock.open.includes(id) && !missingPanels.has(id)),
    [dock.open, missingPanels],
  );
  // The Library's grid is its main screen: with nothing open it has the main area too.
  const filling = fillingPanel(active, center === null, WIDE_PANELS);
  const sizedPanels = useMemo(() => shownPanels.filter((id) => id !== filling), [shownPanels, filling]);
  const widths = usePanelWidths(sizedPanels);

  const togglePin = useLatestCallback((id: PanelId) => changeDock((d) => togglePinIn(d, id)));
  const showScreen = useLatestCallback((id: PanelId) => goHome(id));
  const layout = useMemo<DockLayout>(
    () => ({ ...widths, filling, isPinned: (id) => dock.pinned.includes(id), togglePin, showScreen }),
    [widths, filling, dock.pinned, togglePin, showScreen],
  );

  /** These views fit a phone, which then shows them alone. */
  const narrow = center !== null && PHONE_VIEWS.has(center);
  /** And this is where the way back from the runs leads there: the list instead of its main screen. */
  const listAlone = center === null && active === "runs";

  const navOpenItem = useLatestCallback(openItem);
  const navNewItem = useLatestCallback(newItem);
  const navOpenPanel = useLatestCallback(openPanel);
  const navBack = useLatestCallback(goBack);
  const backLabel = center === null ? null : history[history.length - 1]?.label ?? null;
  const nav = useMemo<ShellNav>(
    () => ({ openItem: navOpenItem, newItem: navNewItem, openPanel: navOpenPanel, back: navBack, backLabel, screenState }),
    [navOpenItem, navNewItem, navOpenPanel, navBack, backLabel, screenState],
  );

  return (
    <ShellNavContext.Provider value={nav}>
    <div className="flex h-dvh overflow-hidden bg-slate-950">
      <DockRail
        open={new Set(dock.open)}
        onToggle={togglePanel}
        badges={{
          runs: pendingApprovals > 0 ? pendingApprovals : undefined,
          approvals: waitingForMe > 0 ? waitingForMe : undefined,
        }}
        alerts={{ approvals: waitingForMe > 0 ? `${waitingForMe} waiting for you` : undefined }}
        hidden={hiddenIcons}
        footer={
          <div className="flex flex-col items-center gap-2">
            <TeamTag me={me} onOpen={openMyTeam} />
            <BackendHealthIndicator compact />
            <BrainHealthIndicator compact
              active={isSuperAdmin(me) ? adminOpenAt("gbrain") : center === "brains"}
              onClick={isSuperAdmin(me) ? () => toggleAdmin("gbrain") : () => (center === "brains" ? goHome() : show({ view: "brains", owner: null }, () => {}))} />
            <SentryHealthIndicator active={adminOpenAt("sentry")}
              onClick={isSuperAdmin(me) ? () => toggleAdmin("sentry") : undefined} />
          </div>
        }
        end={
          <>
            <AdminDockButton me={me} active={center === "admin"}
              onOpen={() => (toggledCenter<CenterViewName, AdminTab>(center, "admin") === null ? goHome() : openAdmin(adminTab))} />
            <SignOutButton />
          </>
        }
      />

      <DockContext.Provider value={layout}>
        <div className={clsx("flex min-w-0 overflow-x-auto", filling && "flex-1", narrow && "max-md:hidden", listAlone && "max-md:flex-1")} data-testid="dock-panels">
          {shownPanels.map(renderPanel)}
        </div>
      </DockContext.Provider>

      {/* ── Centre ─────────────────────────────────────────────────────── */}
      {!filling && (
        <main className={clsx("flex-1 overflow-hidden flex flex-col", narrow ? "min-w-0 md:min-w-140" : "min-w-140", listAlone && "max-md:hidden")}>
          {center !== null && <BackBar />}
          {renderCenter()}
        </main>
      )}

      {duplicating && (
        <DuplicateWorkflowDialog
          workflow={duplicating}
          onClose={() => setDuplicating(null)}
          onDuplicated={(copy) => void handleDuplicated(copy)}
        />
      )}
      {showModal && (
        <SubmitWorkflowModal
          onSubmit={(run) => {
            setShowModal(false);
            const panel = dock.open.includes("runs") ? "runs" : active;
            show({ view: "run", owner: panel }, () => setSelectedRunId(run.id), { dock: (d) => (panel ? activatePanelIn(d, panel) : d) });
          }}
          onClose={() => setShowModal(false)}
        />
      )}

      {runnerDialog === "connect" && (
        <ConnectRunnerDialog onClose={() => setRunnerDialog(null)} onHaveNumber={() => setRunnerDialog("approve")} />
      )}
      {runnerDialog === "approve" && (
        <ApproveRunnerDialog
          onClose={() => setRunnerDialog(null)}
          onApproved={() => { setRunnersToken((t) => t + 1); setAgentsToken((t) => t + 1); }}
        />
      )}
      {connectApp && (
        <ApproveAppDialog
          link={connectApp}
          onClose={() => setConnectApp(null)}
          onApproved={() => setAgentsToken((t) => t + 1)}
        />
      )}
    </div>
    </ShellNavContext.Provider>
  );
}

// ─── Backend health indicator ─────────────────────────────────────────────────

function BackendHealthIndicator({ compact = false }: { compact?: boolean }) {
  const [healthy, setHealthy] = useState<boolean | null>(null);
  useEffect(() => {
    fetch(`${BACKEND_URL}/health`)
      .then((r) => setHealthy(r.ok))
      .catch(() => setHealthy(false));
  }, []);
  if (healthy === null) return null;
  if (compact) {
    return (
      <span title={`Backend ${healthy ? "online" : "offline"}`}
        className="flex items-center justify-center w-9 h-9">
        {healthy
          ? <Wifi className="w-3.5 h-3.5 text-emerald-400" />
          : <WifiOff className="w-3.5 h-3.5 text-red-400" />}
      </span>
    );
  }
  return (
    <div className="flex items-center gap-1.5">
      {healthy ? <Wifi className="w-3.5 h-3.5 text-emerald-400" /> : <WifiOff className="w-3.5 h-3.5 text-red-400" />}
      <span className={`text-[10px] ${healthy ? "text-emerald-400" : "text-red-400"}`}>
        Backend {healthy ? "online" : "offline"}
      </span>
    </div>
  );
}

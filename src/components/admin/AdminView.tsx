"use client";

import { clsx } from "clsx";
import { Blocks, GitBranch, KeyRound, Plug, ShieldCheck, SlidersHorizontal, UserCog, Users, X } from "lucide-react";
import { isSuperAdmin, type CurrentUser } from "@/lib/api";
import type { IntegrationId } from "@/hooks/useIntegrations";
import { UsersAdmin } from "./UsersAdmin";
import { LoginScriptAdmin } from "./LoginScriptAdmin";
import { AppsAdmin } from "./AppsAdmin";
import { DefinitionReposAdmin } from "./DefinitionReposAdmin";
import { GeneralAdmin } from "./GeneralAdmin";
import { IntegrationsAdmin, isIntegrationId } from "./IntegrationsAdmin";
import { TeamsManager } from "../panels/TeamsPanel";
import type { GitHubSetupStatus } from "@/lib/githubIntegration";

type TabId = "general" | "users" | "teams" | "login-script" | "integrations" | "apps" | "repositories";

/** A tab, or the page of one integration inside the Integrations tab. */
export type AdminTab = TabId | IntegrationId;

const TABS: { id: TabId; label: string; icon: React.ComponentType<{ className?: string }>; explanation: string }[] = [
  { id: "general", label: "General", icon: SlidersHorizontal, explanation: "Settings that apply to everyone who uses this carrier." },
  { id: "users", label: "Users", icon: UserCog, explanation: "Everyone who has signed in, with their team and roles." },
  { id: "teams", label: "Teams", icon: Users, explanation: "Groups of users who share workflows, agents and runtimes." },
  { id: "login-script", label: "Login script", icon: KeyRound,
    explanation: "Code that runs at every login and can set a user's roles and team from what the identity provider says about them." },
  { id: "integrations", label: "Integrations", icon: Blocks,
    explanation: "Services that carrier itself works with. They add triggers, steps and tools to workflows." },
  { id: "apps", label: "Apps", icon: Plug,
    explanation: "Other applications that start carrier's workflows and use its agents, each with a key of its own." },
  { id: "repositories", label: "Repositories", icon: GitBranch,
    explanation: "Git repositories that carrier keeps its agents, workflows, runtime pools and runners in step with." },
];

/**
 * Centre-pane administration for super admins: general settings, every user,
 * the teams (also in the dock's Teams panel, which team admins use for their
 * own team), the login script, the integrations, the connected apps and the
 * definition repositories. Anyone else gets nothing — the backend refuses these routes for them anyway.
 */
export function AdminView({ me, tab, onTabChange, onClose, githubSetup, onOpenWorkflow }: {
  me: CurrentUser | null;
  tab: AdminTab;
  /** Where GitHub's setup redirect left off (`#github-setup-<status>`), shown on the GitHub page. */
  githubSetup?: GitHubSetupStatus | null;
  onTabChange: (tab: AdminTab) => void;
  onClose: () => void;
  /** Open a workflow (an integration's default workflow) in the editor. */
  onOpenWorkflow?: (id: string) => void;
}) {
  if (!isSuperAdmin(me)) return null;
  const integration = isIntegrationId(tab) ? tab : null;
  const shown: TabId = isIntegrationId(tab) ? "integrations" : tab;
  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="flex items-center gap-3 px-4 py-2.5 border-b border-slate-800 bg-slate-900/40 shrink-0">
        <ShieldCheck className="w-4 h-4 text-emerald-400" />
        <span className="text-sm font-bold text-white">Administration</span>
        <div role="tablist" aria-label="Administration" className="flex-1 min-w-0 flex flex-wrap items-center gap-1 ml-2">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button key={id} role="tab" aria-selected={shown === id} onClick={() => onTabChange(id)}
              className={clsx(
                "flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors",
                shown === id ? "bg-slate-800 text-emerald-300" : "text-slate-500 hover:text-slate-200 hover:bg-slate-800/60",
              )}>
              <Icon className="w-3.5 h-3.5" />{label}
            </button>
          ))}
        </div>
        <button onClick={onClose} title="Close administration"
          className="p-1 rounded-sm hover:bg-slate-800 text-slate-500 hover:text-slate-200">
          <X className="w-4 h-4" />
        </button>
      </div>
      <p data-testid="admin-explanation" className="px-4 py-2 border-b border-slate-800 text-[11px] text-slate-400 shrink-0">
        {TABS.find((t) => t.id === shown)?.explanation}
      </p>
      {shown === "general" ? <GeneralAdmin />
        : shown === "users" ? <UsersAdmin me={me} />
        : shown === "teams" ? <TeamsManager me={me} wide />
        : shown === "repositories" ? <DefinitionReposAdmin me={me} />
        : shown === "integrations" ? (
          <IntegrationsAdmin selected={integration} onSelect={(id) => onTabChange(id ?? "integrations")}
            githubSetup={githubSetup} onOpenWorkflow={onOpenWorkflow} />
        )
        : shown === "apps" ? <AppsAdmin />
        : <LoginScriptAdmin />}
    </div>
  );
}

"use client";

import { clsx } from "clsx";
import { Brain, GitBranch, KeyRound, Plug, ShieldCheck, UserCog, Users, X } from "lucide-react";
import { GithubIcon } from "@/components/GithubIcon";
import { isSuperAdmin, type CurrentUser } from "@/lib/api";
import { UsersAdmin } from "./UsersAdmin";
import { LoginScriptAdmin } from "./LoginScriptAdmin";
import { SentryAdmin } from "./SentryAdmin";
import { GbrainAdmin } from "./GbrainAdmin";
import { GitHubAdmin } from "./GitHubAdmin";
import { AppsAdmin } from "./AppsAdmin";
import { DefinitionReposAdmin } from "./DefinitionReposAdmin";
import { TeamsManager } from "../panels/TeamsPanel";
import type { GitHubSetupStatus } from "@/lib/githubIntegration";
import { SentryIcon } from "../SentryIntegration";

/** "integrations" is the Sentry tab (its id predates the gbrain one). */
export type AdminTab = "users" | "teams" | "repositories" | "login-script" | "integrations" | "gbrain" | "github" | "apps";

const TABS: { id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "users", label: "Users", icon: UserCog },
  { id: "teams", label: "Teams", icon: Users },
  { id: "repositories", label: "Repositories", icon: GitBranch },
  { id: "login-script", label: "Login script", icon: KeyRound },
  { id: "integrations", label: "Sentry", icon: SentryIcon },
  { id: "gbrain", label: "gbrain", icon: Brain },
  { id: "github", label: "GitHub", icon: GithubIcon },
  { id: "apps", label: "Apps", icon: Plug },
];

/**
 * Centre-pane administration for super admins: every user, the teams
 * (also in the dock's Teams panel, which team admins use for their own team),
 * the definition repositories, the login script, the integrations (Sentry, gbrain, GitHub) and the connected apps. Anyone else
 * gets nothing — the backend refuses these routes for them anyway.
 */
export function AdminView({ me, tab, onTabChange, onClose, githubSetup, onOpenWorkflow }: {
  me: CurrentUser | null;
  tab: AdminTab;
  /** Where GitHub's setup redirect left off (`#github-setup-<status>`), shown on the GitHub tab. */
  githubSetup?: GitHubSetupStatus | null;
  onTabChange: (tab: AdminTab) => void;
  onClose: () => void;
  /** Open a workflow (an integration's default workflow) in the editor. */
  onOpenWorkflow?: (id: string) => void;
}) {
  if (!isSuperAdmin(me)) return null;
  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="flex items-center gap-3 px-4 py-2.5 border-b border-slate-800 bg-slate-900/40 shrink-0">
        <ShieldCheck className="w-4 h-4 text-emerald-400" />
        <span className="text-sm font-bold text-white">Administration</span>
        <div role="tablist" aria-label="Administration" className="flex items-center gap-1 ml-2">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button key={id} role="tab" aria-selected={tab === id} onClick={() => onTabChange(id)}
              className={clsx(
                "flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors",
                tab === id ? "bg-slate-800 text-emerald-300" : "text-slate-500 hover:text-slate-200 hover:bg-slate-800/60",
              )}>
              <Icon className="w-3.5 h-3.5" />{label}
            </button>
          ))}
        </div>
        <span className="flex-1" />
        <button onClick={onClose} title="Close administration"
          className="p-1 rounded-sm hover:bg-slate-800 text-slate-500 hover:text-slate-200">
          <X className="w-4 h-4" />
        </button>
      </div>
      {tab === "users" ? <UsersAdmin me={me} />
        : tab === "teams" ? <TeamsManager me={me} wide />
        : tab === "repositories" ? <DefinitionReposAdmin me={me} />
        : tab === "integrations" ? <SentryAdmin onOpenWorkflow={onOpenWorkflow} />
        : tab === "gbrain" ? <GbrainAdmin onOpenWorkflow={onOpenWorkflow} />
        : tab === "github" ? <GitHubAdmin setupStatus={githubSetup} />
        : tab === "apps" ? <AppsAdmin />
        : <LoginScriptAdmin />}
    </div>
  );
}

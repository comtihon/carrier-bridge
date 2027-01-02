"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { useSWRConfig } from "swr";
import { useChatSettings, useChatSettingsChoices } from "@/hooks/useChatAdmin";
import { isApiStatus } from "@/lib/api";
import {
  saveChatSettings,
  type ChatSettings, type ChatSettingsSection as Stored, type TeamChatSettings, type UsageStanding, type UserChatSettings,
} from "@/lib/chatApi";
import { engineProblem, settingsToSave } from "@/lib/chatSettings";
import { hasCap, standingParts } from "@/lib/chatUsage";
import { useUnsavedChanges } from "../../shell/unsavedChanges";
import { GeneralSection } from "../GeneralAdmin";
import { CapsFields } from "./CapsFields";
import { EngineFields } from "./EngineFields";
import { EntryList } from "./EntryList";
import { PriceFields } from "./PriceFields";
import { ToolsFields } from "./ToolsFields";
import { WorkFields } from "./WorkFields";

const DESCRIPTION = "What answers in the chat, what it may use, and how much of it.";

/** Administration > General > Chat. Nothing on a backend without these settings. */
export function ChatSettingsSection() {
  const { section, supported, error, reload } = useChatSettings();
  // The form starts again from what is stored when that is read or saved anew.
  const [round, setRound] = useState(0);
  if (!supported) return null;
  if (error) {
    return (
      <GeneralSection title="Chat" description={DESCRIPTION}>
        <p role="alert" className="text-xs text-red-400">
          Could not load the chat settings: {error}{" "}
          <button type="button" onClick={() => void reload()} className="text-sky-400 hover:underline">Try again</button>
        </p>
      </GeneralSection>
    );
  }
  if (!section) return null;
  return (
    <GeneralSection title="Chat" description={DESCRIPTION}>
      <ChatSettingsForm key={round} stored={section}
        onStored={(next) => { void reload(next, { revalidate: false }); setRound((r) => r + 1); }}
        onReload={async () => { await reload(); setRound((r) => r + 1); }} />
    </GeneralSection>
  );
}

function summaryOf(entry: TeamChatSettings | UserChatSettings, standing: UsageStanding | undefined): string {
  const engine = "engine" in entry ? entry.engine : null;
  return [
    ...(engine ? [`runs on ${engine.kind === "llm" ? engine.model ?? engine.provider ?? "the default LLM" : engine.kind === "agent" ? "an agent" : "a runtime"}`] : []),
    ...(entry.tools ? [entry.tools.length === 0 ? "no tools" : `${entry.tools.length} tool ${entry.tools.length === 1 ? "group" : "groups or tools"}`] : []),
    ...(hasCap(entry.caps) ? [standing ? `${standingParts(standing).join(", ")} ${standing.period === "day" ? "today" : "this month"}` : "limited"] : []),
  ].join(" · ") || "nothing set yet";
}

function ChatSettingsForm({ stored, onStored, onReload }: {
  stored: Stored;
  onStored: (section: Stored) => void;
  onReload: () => Promise<void>;
}) {
  const [value, setValue] = useState<ChatSettings>(stored.value);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outdated, setOutdated] = useState(false);
  const { tools, usage, teams, users } = useChatSettingsChoices();
  const { mutate } = useSWRConfig();
  useUnsavedChanges(() => value);
  const dirty = value !== stored.value;

  const set = (change: Partial<ChatSettings>) => setValue((v) => ({ ...v, ...change }));
  const setTeam = (id: string, change: Partial<TeamChatSettings>) =>
    setValue((v) => ({ ...v, teams: v.teams.map((t) => (t.team_id === id ? { ...t, ...change } : t)) }));
  const setUser = (id: string, change: Partial<UserChatSettings>) =>
    setValue((v) => ({ ...v, users: v.users.map((u) => (u.user_id === id ? { ...u, ...change } : u)) }));

  const teamName = (id: string) => teams?.find((t) => t.id === id)?.name ?? id;
  const userName = (id: string) => {
    const user = users?.find((u) => u.sub === id);
    return user?.name ?? user?.email ?? id;
  };
  const standingOf = (scope: "team" | "user", id: string) => usage?.find((s) => s.scope === scope && s.id === id);

  const problems = [
    ...[engineProblem(value.engine)].flatMap((p) => (p ? [`For everyone: ${p}.`] : [])),
    ...value.teams.flatMap((t) => {
      const problem = t.engine && engineProblem(t.engine);
      return problem ? [`${teamName(t.team_id)}: ${problem}.`] : [];
    }),
  ];

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (problems.length > 0) return setError(problems.join(" "));
    setSaving(true);
    setError(null);
    setOutdated(false);
    try {
      const saved = await saveChatSettings(settingsToSave(value), stored.version);
      void mutate("/chat/usage/all");
      onStored(saved);
    } catch (err) {
      setOutdated(isApiStatus(err, 409));
      setError(err instanceof Error ? err.message : "Save failed");
      setSaving(false);
    }
  }

  return (
    <form aria-label="Chat settings" onSubmit={(e) => void save(e)} className="space-y-6">
      <Part title="For everyone" hint="A team can have its own below.">
        <EngineFields engine={value.engine} onChange={(engine) => engine && set({ engine })} />
      </Part>

      {value.work && (
        <Part title="Work" hint="Asked to make, change or research something, the chat can have agents do it. They plan the jobs themselves.">
          <WorkFields work={value.work} onChange={(work) => set({ work })} />
        </Part>
      )}

      <Part title="Teams" hint="Only teams with a setting of their own are listed. Every other team uses the above, all tools and no limit.">
        <EntryList kind="team"
          entries={value.teams.map((t) => ({ id: t.team_id, name: teamName(t.team_id), summary: summaryOf(t, standingOf("team", t.team_id)) }))}
          candidates={teams}
          onAdd={(team_id) => set({ teams: [...value.teams, { team_id, engine: null, tools: null, caps: null }] })}
          onRemove={(id) => set({ teams: value.teams.filter((t) => t.team_id !== id) })}>
          {(id) => {
            const team = value.teams.find((t) => t.team_id === id);
            return team && (
              <>
                <EngineFields inherit engine={team.engine} onChange={(engine) => setTeam(id, { engine })} />
                <ToolsFields tools={team.tools} groups={tools} allLabel="All tools" onChange={(next) => setTeam(id, { tools: next })} />
                <CapsFields caps={team.caps} standing={standingOf("team", id)} onChange={(caps) => setTeam(id, { caps })} />
              </>
            );
          }}
        </EntryList>
      </Part>

      <Part title="Users" hint="A user's tools replace those of the team. Limits of the user and of the team both apply.">
        <EntryList kind="user"
          entries={value.users.map((u) => ({ id: u.user_id, name: userName(u.user_id), summary: summaryOf(u, standingOf("user", u.user_id)) }))}
          candidates={users?.map((u) => ({
            id: u.sub, name: u.name ?? u.email ?? u.sub, hint: [u.name ? u.email : null, u.team_name].filter(Boolean).join(" · "),
          }))}
          onAdd={(user_id) => set({ users: [...value.users, { user_id, tools: null, caps: null }] })}
          onRemove={(id) => set({ users: value.users.filter((u) => u.user_id !== id) })}>
          {(id) => {
            const user = value.users.find((u) => u.user_id === id);
            return user && (
              <>
                <ToolsFields tools={user.tools} groups={tools} allLabel="The same as the team" onChange={(next) => setUser(id, { tools: next })} />
                <CapsFields caps={user.caps} standing={standingOf("user", id)} onChange={(caps) => setUser(id, { caps })} />
              </>
            );
          }}
        </EntryList>
      </Part>

      <Part title="Prices" hint="US dollars per million tokens, for models whose provider reports no cost. Costs are estimates.">
        <PriceFields prices={value.prices} onChange={(prices) => set({ prices })} />
      </Part>

      {error && (
        <p role="alert" className="text-xs text-red-400 whitespace-pre-wrap wrap-break-word">
          {outdated ? "Somebody else saved these settings meanwhile, so yours were not saved. " : ""}{error}
        </p>
      )}
      <div className="flex items-center gap-3">
        <button type="submit" disabled={saving || !dirty}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white disabled:opacity-50 transition-colors">
          {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}Save chat settings
        </button>
        {outdated && (
          <button type="button" onClick={() => void onReload()} className="text-xs text-sky-400 hover:underline">
            Load the stored settings (drops yours)
          </button>
        )}
        {stored.updated_by && <span className="text-[11px] text-slate-500">Last saved by {stored.updated_by}</span>}
      </div>
    </form>
  );
}

function Part({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="space-y-2">
      <div>
        <h3 className="text-xs font-semibold text-slate-200">{title}</h3>
        <p className="text-[11px] text-slate-500">{hint}</p>
      </div>
      {children}
    </section>
  );
}

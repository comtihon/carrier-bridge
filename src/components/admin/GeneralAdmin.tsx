"use client";

import { AgentRolesSection } from "./AgentRolesSection";
import { AutocleanSection } from "./AutocleanSection";
import { ChatSettingsSection } from "./chat/ChatSettingsSection";
import { LibrarySearchSettings } from "./LibrarySearchSettings";

/**
 * Administration > General: settings that apply to everyone, one section per
 * topic. To add one, write a component that renders a `GeneralSection` (or
 * nothing, when the backend does not have the setting) and add it to `SECTIONS`.
 */
const SECTIONS: Array<{ id: string; Section: React.ComponentType }> = [
  { id: "chat", Section: ChatSettingsSection },
  { id: "agent-roles", Section: AgentRolesSection },
  { id: "autoclean", Section: AutocleanSection },
  { id: "library", Section: LibrarySearchSettings },
];

export function GeneralSection({ title, description, children }: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={title} className="space-y-3 border-b border-slate-800 pb-6">
      <div>
        <h2 className="text-sm font-semibold text-white">{title}</h2>
        <p className="text-[11px] text-slate-500">{description}</p>
      </div>
      {children}
    </section>
  );
}

export function GeneralAdmin({ sections = SECTIONS }: { sections?: typeof SECTIONS }) {
  return (
    <div className="flex-1 overflow-y-auto px-4 py-4">
      <div className="peer space-y-6 max-w-3xl">
        {sections.map(({ id, Section }) => <Section key={id} />)}
      </div>
      {/* Only while no section has anything to show. */}
      <p className="hidden peer-empty:block text-xs text-slate-500 text-center py-6">This backend has no general settings yet.</p>
    </div>
  );
}

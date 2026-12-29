"use client";

import type { ChatToolGroup } from "@/lib/chatApi";
import { unknownTools, withGroup } from "@/lib/chatSettings";

const AREAS: Record<string, string> = {
  datasource_operations: "Datasource operations", gbrain: "Shared memory (gbrain), read only",
};

/** "mcp:gbrain" → "gbrain (MCP server)". */
export function toolGroupLabel(id: string): string {
  if (AREAS[id]) return AREAS[id];
  if (id.startsWith("mcp:")) return `${id.slice(4)} (MCP server)`;
  if (id.startsWith("cli:")) return `${id.slice(4)} (command line)`;
  const words = id.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function Check({ label, checked, disabled, onChange, title }: {
  label: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void; title?: string;
}) {
  return (
    <label className="flex items-center gap-2 text-xs text-slate-300" title={title}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="accent-sky-500" />
      <span className="wrap-break-word min-w-0">{label}</span>
    </label>
  );
}

/** What the chat may use: null = `allLabel`, else exactly the ticked groups and tools. */
export function ToolsFields({ tools, groups, allLabel, onChange }: {
  tools: string[] | null;
  groups: ChatToolGroup[] | undefined;
  allLabel: string;
  onChange: (tools: string[] | null) => void;
}) {
  const set = (name: string, on: boolean) => {
    const others = (tools ?? []).filter((t) => t !== name);
    onChange(on ? [...others, name] : others);
  };
  return (
    <fieldset className="space-y-2">
      <legend className="text-[11px] text-slate-400">Tools</legend>
      <Check label={allLabel} checked={tools === null} onChange={(on) => onChange(on ? null : [])} />
      {tools !== null && (
        <div className="space-y-1.5 pl-5">
          {!groups && <p className="text-[11px] text-slate-500">The list of tools could not be loaded. What is set stays as it is.</p>}
          {groups?.map((group) => {
            const whole = tools.includes(group.id);
            const some = group.tools.filter((t) => tools.includes(t.name)).length;
            return (
              <div key={group.id} className="space-y-1">
                <Check label={toolGroupLabel(group.id)} checked={whole} onChange={(on) => onChange(withGroup(tools, group, on))} />
                {group.tools.length > 0 && (
                  <details className="pl-5">
                    <summary className="cursor-pointer text-[11px] text-slate-500">
                      {whole ? `All ${group.tools.length} tools` : `${some} of ${group.tools.length} tools`}
                    </summary>
                    <div className="mt-1 space-y-1">
                      {group.tools.map((tool) => (
                        <Check key={tool.name} label={tool.name} title={tool.description ?? undefined}
                          checked={whole || tools.includes(tool.name)} disabled={whole} onChange={(on) => set(tool.name, on)} />
                      ))}
                    </div>
                  </details>
                )}
              </div>
            );
          })}
          {groups && unknownTools(tools, groups).map((name) => (
            <Check key={name} label={`${name} (not available now)`} checked onChange={() => set(name, false)} />
          ))}
          {tools.length === 0 && <p className="text-[11px] text-amber-300">Nothing is ticked: the chat can only talk.</p>}
        </div>
      )}
    </fieldset>
  );
}

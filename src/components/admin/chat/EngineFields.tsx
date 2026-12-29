"use client";

import { useId } from "react";
import { useEngineChoices } from "@/hooks/useChatAdmin";
import { useLlmProviders } from "@/hooks/useLlmProviders";
import type { ChatEngine } from "@/lib/chatApi";
import { emptyEngine } from "@/lib/chatSettings";
import { agentDisplayName } from "@/lib/runners";
import { dsFieldCls } from "../../fieldStyles";

type RuntimeEngine = Extract<ChatEngine, { kind: "runtime" }>;
type LlmEngine = Extract<ChatEngine, { kind: "llm" }>;

const INHERIT = "inherit";

function Field({ label, children }: { label: string; children: (id: string) => React.ReactNode }) {
  const id = useId();
  return (
    <div className="space-y-1 min-w-0">
      <label htmlFor={id} className="block text-[11px] text-slate-400">{label}</label>
      {children(id)}
    </div>
  );
}

/** Options by name; a stored choice that is not among them stays selectable, so opening the form changes nothing. */
function Options({ items, value }: { items: Array<{ id: string; name: string }>; value: string }) {
  return (
    <>
      {items.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      {value && !items.some((item) => item.id === value) && <option value={value}>{value} (not found)</option>}
    </>
  );
}

/** What runs the chat. With `inherit`, null means "the same as for everyone". */
export function EngineFields({ engine, onChange, inherit = false }: {
  engine: ChatEngine | null;
  onChange: (engine: ChatEngine | null) => void;
  inherit?: boolean;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Runs on">
        {(id) => (
          <select id={id} className={dsFieldCls} value={engine?.kind ?? INHERIT}
            onChange={(e) => onChange(e.target.value === INHERIT ? null : emptyEngine(e.target.value as ChatEngine["kind"]))}>
            {inherit && <option value={INHERIT}>Same as for everyone</option>}
            <option value="llm">LLM: a provider and model</option>
            <option value="agent">Agent: one of the agents</option>
            <option value="runtime">Runtime: an agent on a machine or pool</option>
          </select>
        )}
      </Field>
      {engine?.kind === "llm" && <LlmFields engine={engine} onChange={onChange} />}
      {engine?.kind === "agent" && <AgentField agentId={engine.agent_id} onChange={onChange} />}
      {engine?.kind === "runtime" && <RuntimeFields engine={engine} onChange={onChange} />}
    </div>
  );
}

function ModelField({ model, placeholder, onChange }: {
  model: string | null; placeholder: string; onChange: (model: string | null) => void;
}) {
  return (
    <Field label="Model">
      {(id) => <input id={id} className={dsFieldCls} value={model ?? ""} placeholder={placeholder} onChange={(e) => onChange(e.target.value || null)} />}
    </Field>
  );
}

function LlmFields({ engine, onChange }: { engine: LlmEngine; onChange: (engine: ChatEngine) => void }) {
  const { names, defaultProvider, getDefaultModel } = useLlmProviders();
  const provider = engine.provider ?? "";
  return (
    <>
      <Field label="Provider">
        {(id) => (
          <select id={id} className={dsFieldCls} value={provider}
            onChange={(e) => onChange({ kind: "llm", provider: e.target.value || null, model: null })}>
            <option value="">Default of this deployment{defaultProvider ? ` (${defaultProvider})` : ""}</option>
            <Options items={names.map((name) => ({ id: name, name }))} value={provider} />
          </select>
        )}
      </Field>
      <ModelField model={engine.model} placeholder={getDefaultModel(engine.provider ?? defaultProvider) ?? "Default of the provider"}
        onChange={(model) => onChange({ ...engine, model })} />
    </>
  );
}

function AgentField({ agentId, onChange }: { agentId: string; onChange: (engine: ChatEngine) => void }) {
  const { agents } = useEngineChoices();
  return (
    <Field label="Agent">
      {(id) => (
        <select id={id} className={dsFieldCls} value={agentId} onChange={(e) => onChange({ kind: "agent", agent_id: e.target.value })}>
          <option value="">Choose an agent…</option>
          <Options items={agents} value={agentId} />
        </select>
      )}
    </Field>
  );
}

function RuntimeFields({ engine, onChange }: { engine: RuntimeEngine; onChange: (engine: ChatEngine) => void }) {
  const { runners, pools } = useEngineChoices();
  const pool = pools.find((p) => p.id === engine.pool_id);
  const runner = runners.find((r) => r.id === engine.runner_id);
  const place = engine.pool_id ? `pool:${engine.pool_id}` : engine.runner_id ? `runner:${engine.runner_id}` : "";
  const agents = runner?.agents ?? Object.keys(pool?.agents ?? {});
  const acp = engine.acp_agent ?? "";

  function move(to: string) {
    const [kind, id] = [to.slice(0, to.indexOf(":")), to.slice(to.indexOf(":") + 1)];
    // The agent and model belong to the machine left.
    const rest = { kind: "runtime", acp_agent: null, model: null } as const;
    onChange(kind === "pool" ? { ...rest, pool_id: id } : { ...rest, runner_id: id });
  }

  return (
    <>
      <Field label="Machine or pool">
        {(id) => (
          <select id={id} className={dsFieldCls} value={place} onChange={(e) => move(e.target.value)}>
            <option value="">Choose…</option>
            {runners.length > 0 && (
              <optgroup label="Machines">
                {runners.map((r) => <option key={r.id} value={`runner:${r.id}`}>{r.name}{r.online ? "" : " (offline)"}</option>)}
              </optgroup>
            )}
            {pools.length > 0 && (
              <optgroup label="Pools">
                {pools.map((p) => <option key={p.id} value={`pool:${p.id}`}>{p.name}</option>)}
              </optgroup>
            )}
            {place && !pool && !runner && <option value={place}>{engine.pool_id ?? engine.runner_id} (not found)</option>}
          </select>
        )}
      </Field>
      <Field label="Agent on it">
        {(id) => (
          <select id={id} className={dsFieldCls} value={acp} onChange={(e) => onChange({ ...engine, acp_agent: e.target.value || null })}>
            <option value="">{runner?.default_agent ? `Default (${agentDisplayName(runner.default_agent)})` : "Default"}</option>
            <Options items={agents.map((name) => ({ id: name, name: agentDisplayName(name) }))} value={acp} />
          </select>
        )}
      </Field>
      <ModelField model={engine.model} placeholder="Default of the agent" onChange={(model) => onChange({ ...engine, model })} />
    </>
  );
}

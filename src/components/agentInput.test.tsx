import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, createEvent } from "@testing-library/react";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    updateAgent: vi.fn(async (id: string, p: Record<string, unknown>) => ({ id, ...p })),
    listAgentSummaries: vi.fn(async () => []),
    listRunners: vi.fn(async () => []),
    listRuntimePools: vi.fn(async () => []),
  };
});
vi.mock("@/hooks/useLlmProviders", () => ({ useLlmProviders: () => ({ providers: [], defaultProvider: null }) }));

import * as api from "@/lib/api";
import { AgentModal } from "./WorkflowEditor";
import type { AgentDefinition } from "@/lib/api";

const agent: AgentDefinition = {
  id: "codex", name: "Codex", description: "coder", default_runtime: "docker", protocol: "acp", acp_agent: "codex",
  agent_input: {}, image: null, helm_chart: null, helm_values: {},
};

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
});

/** Save the form as it is and return what the backend was sent. */
async function saved(over: Partial<AgentDefinition>, edit?: () => void) {
  render(<AgentModal agent={{ ...agent, ...over }} onSave={vi.fn()} onClose={vi.fn()} />);
  edit?.();
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  await waitFor(() => expect(api.updateAgent).toHaveBeenCalled());
  return vi.mocked(api.updateAgent).mock.calls[0][1];
}

describe("saving an agent keeps what the form does not show", () => {
  it("keeps every other agent_input key", async () => {
    const agent_input = {
      system_prompt: "Review.",
      acp_config_options: { reasoning_effort: "high" },
      acp_session_mode: "plan",
      claude_code_options: { disallowedTools: ["Bash"] },
      tools: ["a"],
    };
    expect((await saved({ agent_input })).agent_input).toEqual(agent_input);
  });

  it("keeps the provider that a runner agent does not show", async () => {
    const payload = await saved({
      default_runtime: "runner", runner_id: "r1", agent_input: { llm_provider: "anthropic" },
    }, () => expect(screen.queryByLabelText("Provider")).toBeNull());
    expect(payload.agent_input).toEqual({ llm_provider: "anthropic" });
  });

  it("keeps nested helm values and the type of the others", async () => {
    const helm_values = { replicas: 2, resources: { cpu: 1 } };
    expect((await saved({ default_runtime: "k8s", helm_values })).helm_values).toEqual(helm_values);
  });

  const extra = () => screen.getByPlaceholderText('{"max_steps": 100}');

  it("shows the options without a field as extra config and saves them where carrier reads them", async () => {
    const agent_input = { system_prompt: "Review.", model: "sonnet", acp_session_mode: "plan" };
    const payload = await saved({ agent_input }, () => {
      expect(JSON.parse((extra() as HTMLTextAreaElement).value)).toEqual({ acp_session_mode: "plan" });
      fireEvent.change(extra(), { target: { value: '{"acp_config_options": {"effort": "medium"}}' } });
    });
    expect(payload.agent_input).toEqual({
      system_prompt: "Review.", model: "sonnet", acp_config_options: { effort: "medium" },
    });
  });

  it("says that options stored inside `extra` have no effect", async () => {
    const agent_input = { extra: { max_steps: 5 } };
    const payload = await saved({ agent_input }, () => {
      expect(screen.getByText(/have no effect/)).toBeInTheDocument();
      fireEvent.change(extra(), { target: { value: '{"max_steps": 5}' } });
    });
    expect(payload.agent_input).toEqual({ max_steps: 5 });
  });

  it.each([
    ['["a"]', /must be a JSON object/],
    ['{"system_prompt": "x"}', /must not contain "system_prompt"/],
  ])("refuses the extra config %s", async (value, message) => {
    render(<AgentModal agent={agent} onSave={vi.fn()} onClose={vi.fn()} />);
    fireEvent.change(extra(), { target: { value } });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(api.updateAgent).not.toHaveBeenCalled();
  });

  it("refuses extra config that is not JSON instead of dropping it", async () => {
    render(<AgentModal agent={agent} onSave={vi.fn()} onClose={vi.fn()} />);
    fireEvent.change(screen.getByPlaceholderText('{"max_steps": 100}'), { target: { value: "{oops" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    expect(await screen.findByText("Extra config is not valid JSON.")).toBeInTheDocument();
    expect(api.updateAgent).not.toHaveBeenCalled();
  });
});

describe("the model of an agent", () => {
  const model = () => screen.getByLabelText(/^Model/);
  const both = { model: "old", acp_config_options: { model: "gpt-5", reasoning_effort: "high" } };

  it("is the one that runs, and saving writes it in both places for Codex", async () => {
    const { agent_input } = await saved({ agent_input: both }, () => expect(model()).toHaveValue("gpt-5"));
    expect(agent_input).toEqual({ model: "gpt-5", acp_config_options: { model: "gpt-5", reasoning_effort: "high" } });
  });

  it("reaches Codex on a carrier that reads only the session option", async () => {
    const { agent_input } = await saved({}, () => fireEvent.change(model(), { target: { value: "gpt-6" } }));
    expect(agent_input).toEqual({ model: "gpt-6", acp_config_options: { model: "gpt-6" } });
  });

  it("is given to Claude Code as `model` alone", async () => {
    const { agent_input } = await saved({ acp_agent: "claude", agent_input: both },
      () => fireEvent.change(model(), { target: { value: "claude-opus-5-6" } }));
    expect(agent_input).toEqual({ model: "claude-opus-5-6", acp_config_options: { reasoning_effort: "high" } });
  });

  it("can be cleared", async () => {
    const { agent_input } = await saved({ agent_input: both }, () => fireEvent.change(model(), { target: { value: "" } }));
    expect(agent_input).toEqual({ acp_config_options: { reasoning_effort: "high" } });
  });
});

describe("the fields of a runtime", () => {
  const FIELDS = {
    provider: () => screen.queryByLabelText("Provider"),
    protocol: () => screen.queryByLabelText("Protocol"),
    pool: () => screen.queryByLabelText("Runtime pool"),
    machine: () => screen.queryByLabelText("Runner"),
    image: () => screen.queryByPlaceholderText("myregistry/my-agent:latest"),
    chart: () => screen.queryByPlaceholderText("oci://registry/chart:1.0.0"),
  };
  it.each([
    ["pool", ["pool"]],
    ["runner", ["machine"]],
    ["local", ["provider", "protocol"]],
    ["docker", ["provider", "protocol", "image"]],
    ["k8s", ["provider", "protocol", "chart"]],
  ])("%s shows only its own", (runtime, expected) => {
    render(<AgentModal agent={agent} onSave={vi.fn()} onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Default Runtime"), { target: { value: runtime } });
    const shown = Object.entries(FIELDS).filter(([, field]) => field()).map(([name]) => name);
    expect(shown).toEqual(expected);
  });

  it("come before the provider and the model", () => {
    render(<AgentModal agent={agent} onSave={vi.fn()} onClose={vi.fn()} />);
    const runtime = screen.getByLabelText("Default Runtime");
    for (const later of [screen.getByLabelText("Provider"), screen.getByLabelText(/^Model/)]) {
      expect(runtime.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });
});

describe("the height of the description", () => {
  it("follows the handle and is remembered", () => {
    const { unmount } = render(<AgentModal agent={agent} onSave={vi.fn()} onClose={vi.fn()} />);
    const handle = screen.getByRole("separator", { name: "Resize description" });
    // jsdom refuses to capture a pointer that is not pressed.
    handle.setPointerCapture = vi.fn();
    const at = (type: "pointerDown" | "pointerMove" | "pointerUp", clientY: number) => {
      const event = createEvent[type](handle);
      // jsdom's PointerEvent may lack the mouse coordinates.
      Object.defineProperty(event, "clientY", { value: clientY });
      fireEvent(handle, event);
    };
    at("pointerDown", 100);
    at("pointerMove", 180);
    at("pointerUp", 180);
    expect(screen.getByLabelText(/^Description/)).toHaveStyle({ height: "144px" });
    at("pointerMove", 300);
    fireEvent.keyDown(handle, { key: "ArrowUp" });
    unmount();

    render(<AgentModal agent={agent} onSave={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByLabelText(/^Description/)).toHaveStyle({ height: "128px" });
  });
});

describe("a built-in agent with settings of its own", () => {
  const coder: Partial<AgentDefinition> = {
    id: "carrier-coder", name: "Coder", description: "Built-in.\n", roles: ["coder"],
    builtin: true, managed_by: "integration:git", agent_input: { system_prompt: "You repair.\n" },
  };
  const rules = () => screen.getByLabelText(/Additional instructions/);

  it("takes own rules and sends carrier's part back exactly as it came", async () => {
    const payload = await saved(coder, () => {
      fireEvent.change(rules(), { target: { value: " Never downgrade. " } });
      fireEvent.change(screen.getByLabelText(/^Model/), { target: { value: "sonnet" } });
    });
    expect(payload).toMatchObject({ name: "Coder", description: "Built-in.\n", roles: ["coder"] });
    expect(payload.agent_input).toMatchObject({
      system_prompt: "You repair.\n", additional_instructions: "Never downgrade.", model: "sonnet",
    });
  });

  it("removes emptied rules", async () => {
    const agent_input = { ...coder.agent_input, additional_instructions: "Old rule." };
    const payload = await saved({ ...coder, agent_input }, () => {
      expect(rules()).toHaveValue("Old rule.");
      fireEvent.change(rules(), { target: { value: "" } });
    });
    expect(payload.agent_input).toEqual(coder.agent_input);
  });

  it("does not let carrier's part be edited", () => {
    render(<AgentModal agent={{ ...agent, ...coder }} onSave={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByLabelText("Name")).toBeDisabled();
    expect(screen.getByLabelText(/^Description/)).toBeDisabled();
    expect(screen.getByLabelText("System prompt")).toHaveAttribute("readonly");
    expect(rules()).toBeEnabled();
  });

  it("asks for no such rules for other agents", () => {
    render(<AgentModal agent={agent} onSave={vi.fn()} onClose={vi.fn()} />);
    expect(screen.queryByLabelText(/Additional instructions/)).toBeNull();
    expect(screen.getByLabelText("Name")).toBeEnabled();
  });
});

/**
 * The setup wizard: suggested once, skippable, startable later, and nothing
 * is installed or proposed that was not selected.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";

vi.mock("@/lib/oidc", () => ({ getAccessToken: vi.fn(async () => undefined) }));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    getIntegrationSetups: vi.fn(),
    checkIntegrationSetups: vi.fn(),
    applyIntegrationSetups: vi.fn(),
    skipIntegrationSetups: vi.fn(async () => undefined),
  };
});

import * as api from "@/lib/api";
import { needsOf, placesOf, withIncluded } from "@/lib/integrationSetups";
import type { IntegrationSetup, IntegrationSetupsView, SetupNeed } from "@/lib/types";
import { IntegrationSetups } from "./IntegrationSetups";

function setup(key: string, changes: Partial<IntegrationSetup> = {}): IntegrationSetup {
  return { key, name: `Setup ${key}`, description: "", includes: [], installed: false, workflows: [], agents: [], needs: [], ...changes };
}

function need(changes: Partial<SetupNeed> = {}): SetupNeed {
  return { key: "app", target: null, title: "GitHub App", status: "done", required: true, detail: "Fine.", link: null, files: [], ...changes };
}

const VIEW: IntegrationSetupsView = {
  integration: "github", label: "GitHub", configured: true, skipped: false, suggested: true,
  targets: ["acme/api", "acme/web"],
  setups: [
    setup("review", {
      agents: [
        { roles: ["reviewer"], agent_id: "strict", shipped: false, passed_over: ["open"] },
        { roles: ["researcher"], agent_id: null, shipped: false, passed_over: [] },
      ],
    }),
    setup("autofix"),
    setup("autobump", { includes: ["autofix"] }),
  ],
};

function checkedWith(needs: SetupNeed[]): IntegrationSetupsView {
  return { ...VIEW, setups: VIEW.setups.map((s) => ({ ...s, needs })) };
}

function show() {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><IntegrationSetups integration="github" /></SWRConfig>,
  );
}

const box = (name: string | RegExp) => screen.findByRole("checkbox", { name });
const press = async (name: string) => fireEvent.click(await screen.findByRole("button", { name }));

async function check(needs: SetupNeed[], setupName = "Setup autobump") {
  vi.mocked(api.checkIntegrationSetups).mockResolvedValue(checkedWith(needs));
  show();
  fireEvent.click(await box(setupName));
  fireEvent.click(await box("acme/api"));
  await press("Check prerequisites");
  await screen.findByRole("list", { name: "Prerequisites" });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.getIntegrationSetups).mockResolvedValue(VIEW);
});

describe("suggestion", () => {
  it("is remembered as skipped and can be started later", async () => {
    show();
    vi.mocked(api.getIntegrationSetups).mockResolvedValue({ ...VIEW, skipped: true, suggested: false });
    await press("Skip, do not suggest again");
    await waitFor(() => expect(api.skipIntegrationSetups).toHaveBeenCalledWith("github", true));
    await press("Set up workflows");
    expect(await box("Setup review")).not.toBeChecked();
    expect(screen.queryByRole("button", { name: "Skip, do not suggest again" })).toBeNull();
  });

  it("does not open where something is installed, and is absent on an older backend", async () => {
    vi.mocked(api.getIntegrationSetups).mockResolvedValue({
      ...VIEW, suggested: false, setups: [setup("review", { installed: true })],
    });
    const { unmount } = show();
    expect(await screen.findByText("Installed: Setup review.")).toBeInTheDocument();
    unmount();
    vi.mocked(api.getIntegrationSetups).mockResolvedValue(null);
    const { container } = show();
    await waitFor(() => expect(api.getIntegrationSetups).toHaveBeenCalledTimes(2));
    expect(container).toBeEmptyDOMElement();
  });
});

describe("wizard", () => {
  it("starts with nothing selected and shows who would work", async () => {
    show();
    expect(await screen.findByRole("button", { name: "Check prerequisites" })).toBeDisabled();
    fireEvent.click(await box("Setup review"));
    const agents = screen.getByRole("list", { name: "Agents of Setup review" });
    expect(agents).toHaveTextContent("reviewer: strict (yours)");
    expect(agents).toHaveTextContent("others may change it: open");
    expect(agents).toHaveTextContent("researcher: nobody");
  });

  it("shows where each agent works, and where one is missing", async () => {
    const at = (step: string) => ({ workflow: "fix-pull-requests", step });
    const casting = { shipped: false, passed_over: [], optional: false, conditional: false };
    vi.mocked(api.getIntegrationSetups).mockResolvedValue({
      ...VIEW,
      setups: [setup("autofix", {
        workflows: [{ default_key: "fix-pull-requests", workflow_id: null, state: "missing", enabled: false, name: "Fix pull requests" }],
        agents: [
          { ...casting, roles: ["reviewer", "validator"], agent_id: "strict", steps: [at("validate"), at("check")] },
          { ...casting, roles: ["reviewer", "validator"], agent_id: null, steps: [at("validate_workflows")] },
          { ...casting, roles: ["researcher"], agent_id: null, optional: true, conditional: true, steps: [at("validate")] },
        ],
      })],
    });
    show();
    fireEvent.click(await box("Setup autofix"));
    const [first, second, third] = within(screen.getByRole("list", { name: "Agents of Setup autofix" })).getAllByRole("listitem");
    expect(first).toHaveTextContent(/strict \(yours\).*Fix pull requests: validate, check/);
    expect(second).toHaveTextContent(/nobody fits, .*role reviewer or validator\..*Fix pull requests: validate_workflows/);
    expect(third).toHaveTextContent("nobody, the workflow goes on without · asked only where the workflow allows it");
  });

  it("tells for each repository whether tickets are looked up", async () => {
    await check([
      need({ key: "researcher", target: "acme/api", title: "Tickets", required: false, detail: "Everybody may read this repository." }),
      need({ key: "researcher", target: "acme/web", title: "Tickets", required: false, detail: "Allowed all the same." }),
    ]);
    const [api_, web] = within(screen.getByRole("list", { name: "Prerequisites" })).getAllByRole("listitem");
    expect(api_).toHaveTextContent(/acme\/api.*Good to know.*Everybody may read/);
    expect(web).toHaveTextContent(/acme\/web.*Good to know.*Allowed all the same/);
    expect(screen.getByRole("button", { name: "Set up" })).toBeEnabled();
  });

  it("selects what a setup brings along", async () => {
    show();
    fireEvent.click(await box("Setup autobump"));
    expect(await box("Setup autofix")).toBeChecked();
    expect(await box("Setup autofix")).toBeDisabled();
  });

  it("installs nothing while something required is missing", async () => {
    await check([need({ status: "user", detail: "Create it.", link: "javascript:alert(1)" })]);
    expect(screen.getByRole("button", { name: "Set up" })).toBeDisabled();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("proposes files only after consent, which a new selection takes back", async () => {
    vi.mocked(api.applyIntegrationSetups).mockResolvedValue({
      setups: ["autofix", "autobump"], agents: [{ id: "github-coder", outcome: "created" }],
      workflows: [{ id: "github-fix-pull-requests", outcome: "switched_off" }], rules: ["carrier: dependency updates"],
      proposals: [{ target: "acme/api", url: "https://github.com/acme/api/pull/8", detail: "Opened." }],
      open_needs: [need({ key: "workflows_app", title: "App for workflow files", status: "user", required: false })],
    });
    const file = need({ key: "dependabot", target: "acme/api", status: "carrier", required: false, files: [{ path: ".github/dependabot.yml", content: "version: 2" }] });
    await check([file]);
    fireEvent.click(await box(/Open a pull request/));
    fireEvent.click(await box("acme/web"));
    expect(screen.queryByRole("button", { name: "Set up" })).toBeNull();
    await press("Check prerequisites");
    expect(await box(/Open a pull request/)).not.toBeChecked();
    fireEvent.click(await box(/Open a pull request/));
    await press("Set up");
    const result = await screen.findByRole("status");
    expect(api.applyIntegrationSetups).toHaveBeenCalledWith("github", {
      setups: ["autobump"], targets: ["acme/api", "acme/web"], options: {}, propose_changes: true,
    });
    expect(result).toHaveTextContent("switched off");
    expect(within(result).getByRole("link")).toHaveAttribute("href", "https://github.com/acme/api/pull/8");
    expect(result).toHaveTextContent("App for workflow files");
  });

  it("asks which workflow has to succeed", async () => {
    await check([need({ key: "merge_workflow", status: "user", required: false, detail: "Say which workflow." })]);
    fireEvent.change(screen.getByLabelText("Workflow that has to succeed before a merge"), { target: { value: "build.yml" } });
    await press("Check prerequisites");
    await waitFor(() => expect(api.checkIntegrationSetups).toHaveBeenLastCalledWith("github", {
      targets: ["acme/api"], options: { ci_workflow: "build.yml" },
    }));
  });

  it("shows why it was refused", async () => {
    vi.mocked(api.applyIntegrationSetups).mockRejectedValue(new Error("there already is an agent"));
    await check([need()]);
    await press("Set up");
    expect(await screen.findByRole("alert")).toHaveTextContent("there already is an agent");
  });
});

describe("helpers", () => {
  it("name a workflow by its key when it has no name", () => {
    const casting = { roles: ["coder"], agent_id: "a", shipped: true, passed_over: [] };
    expect(placesOf({ ...casting, steps: [{ workflow: "fix", step: "work" }] }, [])).toBe("fix: work");
    expect(placesOf(casting, [])).toBe("");
  });

  it("list what is included and every prerequisite once", () => {
    expect(withIncluded(VIEW.setups, ["autobump"])).toEqual(["autofix", "autobump"]);
    const setups = checkedWith([need(), need({ target: "acme/api" })]).setups;
    expect(needsOf(setups, ["review", "autofix"])).toHaveLength(2);
  });
});

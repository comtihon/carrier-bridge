import type { AgentDefinition } from "./api";

/** What `<UI>/#connect-app=<id>.<code>` names: a pending request and the number that proves it. */
export interface ConnectAppLink {
  id: string;
  code: string;
}

export function parseConnectAppHash(hash: string): ConnectAppLink | null {
  const match = /^#connect-app=([A-Za-z0-9_-]+)\.([0-9]{4,10})$/.exec(hash);
  return match ? { id: match[1], code: match[2] } : null;
}

/** The id of an agent that carrier made for an app: `<kind>-<10 hex digits>-<source agent>`. */
const MADE_FOR_AN_APP = /^[a-z]+-[0-9a-f]{10}-/;

/** Agents an app can get a copy of: those on a machine, or in a pool of machines. */
export function agentsForApps(agents: AgentDefinition[]): AgentDefinition[] {
  return agents.filter((agent) =>
    agent.protocol === "acp" && ["runner", "pool"].includes(agent.default_runtime) && !MADE_FOR_AN_APP.test(agent.id));
}

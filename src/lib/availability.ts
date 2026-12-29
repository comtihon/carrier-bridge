import type { AgentAvailability, Runner, RuntimePool, RuntimePoolMember } from "./api";
import { agentDisplayName, formatAgo, formatClock } from "./runners";

/**
 * Whether an agent on a machine can start work now and, if not, why.
 *
 * Carrier decides (`availability`). One that does not send it yet knows neither
 * the login nor the slots in use, so an agent is then at best "login not
 * checked": never "available" by guess.
 */

export type AgentState = "available" | "unchecked" | "busy" | "out_of_quota" | "signed_out" | "offline" | "gone";

export interface AgentStatus {
  state: AgentState;
  /** "available", "busy 1/1", "out of quota until 18:00", "offline, last seen 2h ago". */
  text: string;
  /** The same for a list of choices: without when it was last seen. */
  short: string;
  /** What to do about it. */
  hint?: string;
}

interface Facts {
  agent: string | null;
  online: boolean;
  usable?: boolean;
  availability?: AgentAvailability | null;
  signedIn?: string;
  /** Undefined: in quota. Null: out of quota, nobody knows until when. */
  limitedUntil?: string | null;
  lastSeen?: string | null;
}

const REPORTED: readonly string[] = ["available", "unchecked", "busy", "out_of_quota", "signed_out", "offline"];

function stateOf(facts: Facts): AgentState {
  if (facts.usable === false) return "gone";
  const said = facts.availability?.state;
  if (said && REPORTED.includes(said)) return said as AgentState;
  if (!facts.online) return "offline";
  if (facts.signedIn === "no") return "signed_out";
  return facts.limitedUntil !== undefined ? "out_of_quota" : "unchecked";
}

/** Where and how to sign in; carrier says the same when a step fails for it. */
function signInHint(agent: string | null): string {
  const commands: Record<string, string> = { claude: "claude auth login", codex: "codex login" };
  const command = agent ? commands[agent] : undefined;
  const what = command ? `Run "${command}"` : "Sign the agent in";
  return `${what} on the machine as the user that runs acp-web-proxy.`;
}

function describe(facts: Facts, now: number): AgentStatus {
  const state = stateOf(facts);
  const plain = (text: string, hint?: string): AgentStatus => ({ state, text, short: text, hint });
  switch (state) {
    case "available": return plain("available");
    case "unchecked":
      return plain("online, login not checked", "The machine cannot tell whether this agent is signed in, or its acp-web-proxy is too old to say.");
    case "busy": {
      const { slots, slots_used: used, waiting } = facts.availability ?? {};
      const count = slots != null && used != null ? ` ${used}/${slots}` : "";
      return plain(`busy${count}${waiting ? `, ${waiting} waiting` : ""}`, "All slots of its concurrency cap are taken; more runs queue.");
    }
    case "out_of_quota":
      return plain(`out of quota${facts.limitedUntil ? ` until ${formatClock(facts.limitedUntil, now)}` : ""}`);
    case "signed_out": return plain("signed out", signInHint(facts.agent));
    case "gone": return plain("gone", "Agent or machine is gone");
    case "offline":
      return { state, short: "offline", text: facts.lastSeen ? `offline, last seen ${formatAgo(facts.lastSeen, now)}` : "offline" };
  }
}

export function runnerAgentStatus(runner: Runner, agent: string, now: number = Date.now()): AgentStatus {
  return describe({
    agent,
    online: runner.online,
    availability: runner.availability?.[agent],
    signedIn: runner.agent_auth?.[agent]?.signed_in,
    limitedUntil: runner.limits?.[agent] ? runner.limits[agent].until : undefined,
    lastSeen: runner.last_seen,
  }, now);
}

export function poolMemberStatus(member: RuntimePoolMember, now: number = Date.now()): AgentStatus {
  const until = member.limited_until;
  return describe({
    agent: member.acp_agent,
    online: member.online,
    usable: member.usable,
    availability: member.availability,
    signedIn: member.signed_in,
    limitedUntil: until == null ? undefined : until === "unknown" ? null : until,
    lastSeen: member.last_seen,
  }, now);
}

/** All agents of a machine in one line; the worst case names the reason. */
export function runnerStatus(runner: Runner, now: number = Date.now()): AgentStatus {
  if (!runner.online) {
    return { state: "offline", short: "offline", text: `offline, last seen ${formatAgo(runner.last_seen, now)}` };
  }
  const agents = runner.agents.map((agent) => runnerAgentStatus(runner, agent, now));
  if (agents.length === 0) return { state: "unchecked", text: "online, no agents", short: "online, no agents" };
  if (agents.every((a) => a.text === agents[0].text)) return agents[0];
  const free = agents.filter((a) => a.state === "available").length;
  const text = `${free} of ${agents.length} agents available`;
  const state = free > 0 ? "available" : agents.some((a) => a.state === "unchecked") ? "unchecked" : agents[0].state;
  return { state, text, short: text };
}

/**
 * "4/6 available", and why the others are not. A carrier that does not send
 * availability gets the count it does know: who is online.
 */
export function poolStatus(pool: RuntimePool, now: number = Date.now()): { text: string; title: string; usable: boolean } {
  if (!pool.members.some((m) => m.availability)) {
    return {
      text: `${pool.online_count}/${pool.member_count} online`,
      title: `${pool.online_count} of ${pool.member_count} member(s) online, ${pool.available_count} in quota`,
      usable: pool.available_count > 0,
    };
  }
  const members = pool.members.map((m) => ({ m, status: poolMemberStatus(m, now) }));
  const free = members.filter(({ status }) => status.state === "available").length;
  const others = members.filter(({ status }) => status.state !== "available").map(({ m, status }) => {
    const agent = m.acp_agent ? agentDisplayName(m.acp_agent) : (m.name ?? m.agent_id);
    return `${agent}${m.runner_name ? ` on ${m.runner_name}` : ""}: ${status.text}`;
  });
  return {
    text: `${free}/${members.length} available`,
    title: others.length ? others.join("\n") : "Every member can start work now",
    usable: free > 0,
  };
}

export interface PoolBadge {
  /** "4/6": members that can start work now, of all. */
  text: string;
  tone: "all" | "some" | "none" | "offline";
  /** The same in words, and why the others cannot. */
  title: string;
}

/** A pool's status as a badge: a count whose colour says how it is doing. */
export function poolBadge(pool: RuntimePool, now: number = Date.now()): PoolBadge {
  const total = pool.member_count;
  const reported = pool.members.some((m) => m.availability);
  const free = reported
    ? pool.members.filter((m) => poolMemberStatus(m, now).state === "available").length
    : pool.available_count;
  const tone = total > 0 && free >= total ? "all" : free > 0 ? "some" : pool.online_count > 0 ? "none" : "offline";
  const lead = total === 0 ? "No members yet"
    : tone === "offline" ? `All ${total} member(s) offline`
      : `${free} of ${total} member(s) can start work now`;
  const why = tone === "all" || total === 0 ? "" : poolStatus(pool, now).title;
  return { text: `${free}/${total}`, tone, title: why ? `${lead}\n${why}` : lead };
}

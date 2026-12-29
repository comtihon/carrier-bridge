/** The list of roles agents can have: section `agents` of the general settings (super admins). */
import { request } from "./api";

export interface AgentRolesSection {
  value: { roles: string[] };
  version: number;
}

export async function getAgentRolesSection(): Promise<AgentRolesSection> {
  return request<AgentRolesSection>("/settings/agents");
}

/** 409 when somebody saved the list after `version`. */
export async function saveAgentRoles(roles: string[], version: number): Promise<AgentRolesSection> {
  return request<AgentRolesSection>("/settings/agents", { method: "PUT", body: JSON.stringify({ value: { roles }, version }) });
}

/**
 * The workflows panel's "group by team": Starred first, then every team from
 * A to Z, public workflows that belong to no team, and private ones last.
 */
import type { Ownership } from "./types";

export interface WorkflowTeamGroup<T> {
  /** `starred`, `team:<id>`, `public` or `private`. */
  key: string;
  label: string;
  workflows: T[];
}

/** Empty groups are left out; a starred workflow appears in Starred only. */
export function groupWorkflowsByTeam<T extends Ownership & { id: string }>(
  list: T[], starredIds: ReadonlySet<string> = new Set(),
): WorkflowTeamGroup<T>[] {
  const starred: T[] = [];
  const open: T[] = [];
  const privates: T[] = [];
  const teams = new Map<string, WorkflowTeamGroup<T>>();
  for (const wf of list) {
    if (starredIds.has(wf.id)) starred.push(wf);
    else if (wf.visibility === "private") privates.push(wf);
    else if (wf.team_id || wf.visibility === "team") {
      const key = `team:${wf.team_id ?? wf.team_name ?? ""}`;
      const group = teams.get(key);
      if (group) group.workflows.push(wf);
      else teams.set(key, { key, label: wf.team_name || wf.team_id || "Team", workflows: [wf] });
    } else open.push(wf);
  }
  return [
    { key: "starred", label: "Starred", workflows: starred },
    ...[...teams.values()].sort((a, b) => a.label.localeCompare(b.label)),
    { key: "public", label: "Public", workflows: open },
    { key: "private", label: "Private", workflows: privates },
  ].filter((group) => group.workflows.length > 0);
}

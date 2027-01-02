import type { Person, Rights, SessionView, Team } from "../client";

/** Somebody who signs in to the fake server. Their token is their id. */
export interface FakePerson extends Person {
  teams?: Team[];
  /** Why they may not talk to the AI, if so. */
  act_reason?: string;
  /** May only read what others have shared. */
  isReader?: boolean;
}

export const canSee = ({ id, teams = [] }: FakePerson, { owner, visibility = "private", team_id }: SessionView): boolean =>
  owner?.id === id || visibility === "public" || (visibility === "team" && teams.some((team) => team.id === team_id));

function rightsIn({ owner }: SessionView, { id, act_reason, isReader = false }: FakePerson): Rights {
  return { act: act_reason === undefined, ...(act_reason !== undefined && { act_reason }), note: !isReader, manage: owner?.id === id };
}

/** The session as this person gets it. */
export const seenBy = (session: SessionView, person: FakePerson | undefined): SessionView =>
  person ? { ...session, can: rightsIn(session, person) } : session;

export const byToken = (people: readonly FakePerson[], headers: HeadersInit | undefined): FakePerson | undefined => {
  const token = new Headers(headers).get("Authorization");
  return people.find(({ id }) => token === `Bearer ${id}`);
};

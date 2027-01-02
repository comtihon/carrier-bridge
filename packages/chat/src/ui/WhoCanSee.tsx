import { useId } from "react";
import { shortName, type Person, type Sharing, type Team, type Visibility } from "../client";

const WHO: Record<Visibility, string> = { private: "Private", team: "Team", public: "Public" };

/** A session for a team is for one of the caller's, the first when none is named. */
export function sharingOf(visibility: Visibility, teams: readonly Team[], id?: string | null): Sharing {
  const team = teams.find((known) => known.id === id) ?? teams[0];
  return visibility === "team" && team ? { visibility, team_id: team.id } : { visibility };
}

const teamName = ({ team_id }: { team_id?: string | null }, teams: readonly Team[]): string | undefined =>
  teams.find(({ id }) => id === team_id)?.name;

/** In a few words, for who has the session open. */
export function whoSees(shared: { visibility?: Visibility; team_id?: string | null }, teams: readonly Team[]): string {
  const { visibility = "private" } = shared;
  const team = visibility === "team" ? teamName(shared, teams) : undefined;
  return team === undefined ? WHO[visibility] : `Team ${team}`;
}

/** `owner`: set when that is somebody else. */
function meaningOf(sharing: Sharing, teams: readonly Team[], owner: Person | undefined): string {
  switch (sharing.visibility) {
    case "private":
      return `Only ${owner ? shortName(owner) : "you"} can read it and write in it.`;
    case "team":
      return `Everybody in the team${teams.length > 0 ? ` ${teamName(sharing, teams) ?? ""}` : ""} can read it and write in it.`;
    case "public":
      return "Everybody who can sign in here can read it and write in it.";
  }
}

interface WhoCanSeeProps {
  visibilities: readonly Visibility[];
  teams: readonly Team[];
  value: Sharing;
  onChange: (value: Sharing) => void;
  isLocked?: boolean;
  owner?: Person | undefined;
}

/** The choice, and what the chosen value means. */
export function WhoCanSee({ visibilities, teams, value, onChange, isLocked = false, owner }: WhoCanSeeProps) {
  const id = useId();
  return (
    <div className="cc-who">
      <label>
        Who can see it
        <select
          value={value.visibility}
          disabled={isLocked}
          aria-describedby={id}
          onChange={(event) => {
            onChange(sharingOf(event.target.value as Visibility, teams));
          }}
        >
          {visibilities.map((visibility) => (
            <option key={visibility} value={visibility}>
              {WHO[visibility]}
            </option>
          ))}
        </select>
      </label>
      {value.visibility === "team" && teams.length > 1 && (
        <label>
          Which team
          <select
            value={value.team_id}
            disabled={isLocked}
            onChange={(event) => {
              onChange(sharingOf("team", teams, event.target.value));
            }}
          >
            {teams.map((team) => (
              <option key={team.id} value={team.id}>
                {team.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <p id={id} role="status">
        {meaningOf(value, teams, owner)}
      </p>
    </div>
  );
}

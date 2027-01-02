import { useEffect, useId, useRef, useState } from "react";
import { rightsOf, type Person, type SessionView, type Sharing as Shared, type Visibility } from "../client";
import { useChat } from "./host";
import { useAction } from "./use-action";
import { sharingOf, WhoCanSee, whoSees } from "./WhoCanSee";

const OPENNESS: Record<Visibility, number> = { private: 0, team: 1, public: 2 };
const DO: Record<Visibility, string> = { private: "Make it private", team: "Open it to the team", public: "Make it public" };

/** Who can see this session, and for who manages it a way to change that. */
export function Sharing({ session }: { session: SessionView }) {
  const { visibilities, teams, me } = useChat();
  const [isOpen, setOpen] = useState(false);
  const { visibility = "private", owner } = session;
  const canChange = rightsOf(session).manage && visibilities.length > 1;
  if (!canChange && visibility === "private") return null;
  const who = whoSees(session, teams);
  const other = owner && owner.id !== me ? owner : undefined;
  return (
    <>
      {canChange ? (
        <button
          type="button"
          className="cc-badge"
          aria-label={`Who can see it: ${who}. Change`}
          aria-haspopup="dialog"
          onClick={() => {
            setOpen(true);
          }}
        >
          {who} <span aria-hidden="true">▾</span>
        </button>
      ) : (
        <span className="cc-badge">{who}</span>
      )}
      {isOpen && (
        <SharingDialog
          session={session}
          owner={other}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

interface SharingDialogProps {
  session: SessionView;
  owner: Person | undefined;
  onClose: () => void;
}

function SharingDialog({ session, owner, onClose }: SharingDialogProps) {
  const { store, visibilities, teams } = useChat();
  const { isBusy, error, run } = useAction();
  const { visibility = "private", team_id } = session;
  const [value, setValue] = useState(() => sharingOf(visibility, teams, team_id));
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const isSame = value.visibility === visibility && (value.team_id ?? null) === (team_id ?? null);
  // What it is now stays a choice, also when the caller could not choose it anew.
  const choices = visibilities.includes(visibility) ? visibilities : [visibility, ...visibilities];
  return (
    <dialog ref={dialog} className="cc-dialog" aria-labelledby={title} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          // Closed by itself, so that the focus goes back.
          void run(() => store.share(value)).then((isDone) => isDone && dialog.current?.close());
        }}
      >
        <h3 id={title}>Who can see this chat</h3>
        <WhoCanSee visibilities={choices} teams={teams} value={value} onChange={setValue} isLocked={isBusy} owner={owner} />
        {!isSame && <p className="cc-warning">{consequence(visibility, value)}</p>}
        <div className="cc-buttons">
          <button type="submit" className="cc-primary" disabled={isSame || isBusy}>
            {DO[value.visibility]}
          </button>
          <button type="button" onClick={() => dialog.current?.close()}>
            Cancel
          </button>
        </div>
        {error !== null && <p role="alert">{error}</p>}
      </form>
    </dialog>
  );
}

const HISTORY = "the whole conversation so far, including what tools returned";

function consequence(now: Visibility, { visibility: next }: Shared): string {
  if (next === "private") return "The others lose this chat at once, and can no longer read what is in it.";
  if (now === next) return `The new team can read ${HISTORY}. The old one loses the chat at once.`;
  if (OPENNESS[next] > OPENNESS[now]) return `They can read ${HISTORY}.`;
  return "Everybody outside the team loses this chat at once.";
}

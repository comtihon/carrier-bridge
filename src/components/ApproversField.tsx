"use client";

import { useEffect, useId, useState } from "react";
import { X } from "lucide-react";
import { isSuperAdmin, isTeamAdmin, listUsers, type UserInfo } from "@/lib/api";
import { useCurrentUser } from "./Visibility";
import { inputCls } from "./githubFieldParts";

/** Whom to suggest: only admins may list users, everybody else types an email. */
function useKnownUsers(enabled: boolean): UserInfo[] {
  const [users, setUsers] = useState<UserInfo[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    listUsers().then((list) => { if (live) setUsers(list); }, () => { /* no suggestions, typing works */ });
    return () => { live = false; };
  }, [enabled]);
  return users;
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** People by email or user id: chips, and an input that adds one. */
function PeopleInput({ value, onChange, label, disabled }: {
  value: string[];
  onChange: (people: string[]) => void;
  label: string;
  disabled?: boolean;
}) {
  const me = useCurrentUser();
  const users = useKnownUsers(!disabled && (isSuperAdmin(me) || isTeamAdmin(me)));
  const [text, setText] = useState("");
  const listId = useId();

  function add() {
    const names = text.split(/[,;\s]+/).filter(Boolean);
    const next = names.reduce((all, name) => (all.some((known) => sameName(known, name)) ? all : [...all, name]), value);
    if (next !== value) onChange(next);
    setText("");
  }
  const nameOf = (person: string) =>
    users.find((u) => u.sub === person || (u.email && sameName(u.email, person)))?.name ?? null;

  return (
    <div className="space-y-1.5">
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1" aria-label={label}>
          {value.map((person) => (
            <li key={person} className="flex items-center gap-1 max-w-full pl-2 pr-1 py-0.5 rounded-full border border-slate-700 bg-slate-800 text-[11px] text-slate-200">
              <span className="truncate" title={person}>{nameOf(person) ?? person}</span>
              {!disabled && (
                <button type="button" aria-label={`Remove ${person}`} title={`Remove ${person}`}
                  onClick={() => onChange(value.filter((p) => p !== person))}
                  className="p-0.5 rounded-full text-slate-500 hover:text-red-400 transition-colors">
                  <X className="w-3 h-3" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!disabled && (
        <>
          <input type="text" aria-label={`Add to ${label.toLowerCase()}`} value={text} list={listId} className={inputCls}
            placeholder="email, then Enter" onChange={(e) => setText(e.target.value)} onBlur={add}
            onKeyDown={(e) => {
              if (e.key !== "Enter" && e.key !== ",") return;
              e.preventDefault();
              add();
            }} />
          <datalist id={listId}>
            {users.filter((u) => !value.includes(u.email ?? u.sub)).map((u) => (
              <option key={u.sub} value={u.email ?? u.sub}>{u.name ?? u.sub}</option>
            ))}
          </datalist>
        </>
      )}
      {disabled && value.length === 0 && <p className="text-[11px] text-slate-500">Nobody is named.</p>}
    </div>
  );
}

const EXPLANATION = "Users who may answer all approvals, or those of their team, can do so without being named.";

/** The people who may answer every approval of a workflow. */
export function WorkflowApproversField({ value, onChange, disabled }: {
  value: string[] | undefined;
  onChange: (approvers: string[]) => void;
  disabled?: boolean;
}) {
  const supported = useCurrentUser()?.approvals !== undefined;
  if (!supported) return null;
  return (
    <fieldset className="space-y-1.5 min-w-0">
      <legend className="text-xs font-medium text-slate-400">
        Approvers <span className="text-slate-500 font-normal">— people who may answer every approval of this workflow</span>
      </legend>
      <PeopleInput label="Approvers" value={value ?? []} onChange={onChange} disabled={disabled} />
      <p className="text-[11px] text-slate-500">{EXPLANATION}</p>
    </fieldset>
  );
}

/** The same for one step. Folded away on steps that seldom ask, unless somebody is named. */
export function StepApproversField({ value, onChange, disabled, main }: {
  value: string[] | undefined;
  onChange: (approvers: string[] | undefined) => void;
  disabled?: boolean;
  /** The step is an approval: the field belongs to what it is about. */
  main?: boolean;
}) {
  const supported = useCurrentUser()?.approvals !== undefined;
  const [open] = useState(main || !!value?.length);
  if (!supported) return null;
  return (
    <details open={open} className="space-y-1.5">
      <summary className="cursor-pointer text-[10px] font-bold text-slate-400 uppercase tracking-wider">
        Step approvers{value?.length ? ` (${value.length})` : ""}
      </summary>
      <p className="text-[10px] text-slate-500">May answer what this step asks for, besides the approvers of the workflow.</p>
      <PeopleInput label="Step approvers" value={value ?? []} disabled={disabled}
        onChange={(people) => onChange(people.length ? people : undefined)} />
    </details>
  );
}

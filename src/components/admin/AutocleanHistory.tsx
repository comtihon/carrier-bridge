"use client";

import { useId, useState } from "react";
import { ChevronDown, ChevronRight, Loader2 } from "lucide-react";
import { restoreFromTrash, setCleanPin } from "@/lib/autocleanApi";
import { useAutocleanLog, useAutocleanOverview, useAutocleanTrash, useCleanPins } from "@/hooks/useAutoclean";
import { formatLastSeen } from "./UsersAdmin";

const btn = "px-2 py-0.5 rounded-sm border border-slate-700 hover:bg-slate-800 text-slate-300 disabled:opacity-40";
const day = (iso: string) => (Number.isNaN(Date.parse(iso)) ? iso : new Date(iso).toLocaleDateString());
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** What the cleanup did, what can still be brought back, and what it never touches. Each is read when opened. */
export function AutocleanHistory() {
  const { data: overview } = useAutocleanOverview();
  const last = overview?.last_run;
  return (
    <div className="space-y-1.5 text-xs text-slate-300">
      <p className="text-[11px] text-slate-500">
        {last
          ? `Last cleaned ${formatLastSeen(last.at)}: ${count(last.scripts, "script")}, ${count(last.agents, "agent")}, ${count(last.runs, "run")}.`
          : overview && "Nothing was cleaned yet."}
      </p>
      <Disclosure title="Log"><Log /></Disclosure>
      <Disclosure title={overview ? `Trash (${overview.trash})` : "Trash"}><Trash /></Disclosure>
      <Disclosure title="Never clean"><Pins /></Disclosure>
    </div>
  );
}

function Disclosure({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="rounded-lg border border-slate-800">
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-1 px-2 py-1.5 text-left font-semibold hover:bg-slate-800/50">
        {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}{title}
      </button>
      <div id={id} hidden={!open} className="px-3 pb-2">{open && children}</div>
    </div>
  );
}

/** Loading, failed or empty; the rows otherwise. */
function Listed<T>({ data, error, empty, children }: {
  data: T[] | null | undefined;
  error: unknown;
  empty: string;
  children: (rows: T[]) => React.ReactNode;
}) {
  if (error) return <p role="alert" className="text-red-400">{error instanceof Error ? error.message : "Request failed"}</p>;
  if (data === undefined) return <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-500" aria-label="Loading" />;
  return data?.length ? children(data) : <p className="text-slate-500">{empty}</p>;
}

function Log() {
  const { data, error } = useAutocleanLog();
  return (
    <Listed data={data} error={error} empty="Nothing was cleaned yet.">
      {(entries) => (
        <ul className="max-h-72 overflow-y-auto space-y-2">
          {entries.map((entry) => (
            <li key={entry.id}>
              <p>
                <time dateTime={entry.at}>{new Date(entry.at).toLocaleString()}</time>:{" "}
                {count(entry.scripts, "script")}, {count(entry.agents, "agent")}, {count(entry.runs, "run")} deleted
              </p>
              <ul className="pl-4 text-slate-500">
                {entry.items.map((item) => <li key={`${item.kind}:${item.id}`}>{item.kind} {item.name || item.id}: {item.reason}</li>)}
                {entry.errors.map((message, i) => <li key={i} className="text-red-400">Failed: {message}</li>)}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </Listed>
  );
}

/** One change at a time, with the backend's refusal next to the row it is about. */
function useRowAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ id: string; message: string } | null>(null);
  async function act(id: string, change: () => Promise<unknown>) {
    setBusy(id);
    setFailed(null);
    try {
      await change();
    } catch (err) {
      setFailed({ id, message: err instanceof Error ? err.message : "Request failed" });
    } finally {
      setBusy(null);
    }
  }
  return { busy, act, errorOf: (id: string) => (failed?.id === id ? failed.message : null) };
}

function Trash() {
  const { data, error, mutate } = useAutocleanTrash();
  const { mutate: reloadOverview } = useAutocleanOverview();
  const { mutate: reloadPins } = useCleanPins();
  const { busy, act, errorOf } = useRowAction();
  const [restored, setRestored] = useState<string | null>(null);
  return (
    <>
      {restored && <p role="status" className="pb-1 text-emerald-300">{restored} is back, and marked “never clean”.</p>}
      <Listed data={data} error={error} empty="The trash is empty.">
        {(items) => (
          <ul className="max-h-72 overflow-y-auto space-y-1">
            {items.map((item) => {
              const name = item.name || item.item_id;
              const problem = errorOf(item.id);
              return (
                <li key={item.id}>
                  <div className="flex items-center gap-2">
                    <span className="flex-1 min-w-0">
                      {item.kind} <span className="text-slate-100">{name}</span>{" "}
                      <span className="text-slate-500">({item.reason}; deleted {day(item.deleted_at)}, gone for good {day(item.expires_at)})</span>
                    </span>
                    <button type="button" disabled={busy !== null} aria-label={`Restore ${name}`} className={btn}
                      onClick={() => void act(item.id, async () => {
                        await restoreFromTrash(item.id);
                        setRestored(name);
                        await Promise.all([mutate(), reloadOverview(), reloadPins()]);
                      })}>Restore</button>
                  </div>
                  {problem && <p role="alert" className="text-red-400">{problem}</p>}
                </li>
              );
            })}
          </ul>
        )}
      </Listed>
    </>
  );
}

function Pins() {
  const { data, error, mutate } = useCleanPins();
  const { busy, act, errorOf } = useRowAction();
  return (
    <Listed data={data} error={error} empty="Nothing is marked. Mark a script or an agent in its editor.">
      {(pins) => (
        <ul className="max-h-72 overflow-y-auto space-y-1">
          {pins.map((pin) => {
            const key = `${pin.kind}:${pin.id}`;
            const problem = errorOf(key);
            return (
              <li key={key}>
                <div className="flex items-center gap-2">
                  <span className="flex-1 min-w-0 break-all">
                    {pin.kind} <span className="font-mono text-slate-100">{pin.id}</span>{" "}
                    <span className="text-slate-500">({pin.by ? `${pin.by}, ` : ""}{day(pin.at)})</span>
                  </span>
                  <button type="button" disabled={busy !== null} aria-label={`Allow cleaning ${pin.kind} ${pin.id} again`} className={btn}
                    onClick={() => void act(key, async () => { await setCleanPin(pin.kind, pin.id, false); await mutate(); })}>
                    Remove mark
                  </button>
                </div>
                {problem && <p role="alert" className="text-red-400">{problem}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </Listed>
  );
}

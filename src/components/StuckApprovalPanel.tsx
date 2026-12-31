"use client";

import { useState } from "react";
import { CheckCircle, ExternalLink, XCircle } from "lucide-react";
import { clsx } from "clsx";
import { approveWorkflowRun, rejectWorkflowRun } from "@/lib/api";
import type { WorkflowRun } from "@/lib/types";
import { Markdown } from "./Markdown";

export const said = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** Only web addresses become links: agents write next to what the backend fills in, so `javascript:` must not. */
const webLink = (value: string): string | null => (/^https?:\/\//i.test(value) ? value : null);

/** What to do first, how carrier goes on and what comes after, each only when somebody said it. */
export function SolutionText({ value }: { value: Record<string, unknown> }) {
  const parts = [
    { label: "Do this first", text: said(value.do_first) },
    { label: "Suggested solution", text: said(value.solution) },
    { label: "What happens then", text: said(value.then) },
  ].filter((part) => part.text);
  if (parts.length === 0) return null;
  return (
    <dl className="space-y-3">
      {parts.map(({ label, text }) => (
        <div key={label}>
          <dt className="text-xs font-medium text-slate-300">{label}</dt>
          <dd className="mt-1 text-xs text-slate-200"><Markdown>{text}</Markdown></dd>
        </div>
      ))}
    </dl>
  );
}

function Diff({ text }: { text: string }) {
  return (
    <pre aria-label="Exact change" className="max-h-96 overflow-auto rounded-lg border border-slate-700 bg-slate-950 p-3 text-[11px] leading-relaxed">
      {text.split("\n").map((line, i) => (
        <span key={i} className={clsx("block whitespace-pre",
          line.startsWith("+") ? "text-emerald-300" : line.startsWith("-") ? "text-red-300" : "text-slate-400")}>
          {line || " "}
        </span>
      ))}
    </pre>
  );
}

interface Props {
  run: WorkflowRun;
  onUpdate: (run: WorkflowRun) => void;
}

/**
 * A run that cannot go on without a person (`interrupt_payload.type: "stuck"`).
 * Nothing here is editable: what is shown describes the request and is not state,
 * so only the note goes along with the answer.
 */
export function StuckApprovalPanel({ run, onUpdate }: Props) {
  if (run.status !== "waiting_approval") return null;
  // Another request is another card: what was typed or sent belongs to the one before.
  return <Card key={run.approval_request ?? JSON.stringify(run.interrupt_payload)} run={run} onUpdate={onUpdate} />;
}

function Card({ run, onUpdate }: Props) {
  const card = run.interrupt_payload ?? {};
  const [note, setNote] = useState("");
  const [sent, setSent] = useState<"approve" | "reject" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const apply = said(card.solution) ? "Apply" : "Try again";
  const diff = said(card.diff);
  const pull = said(card.pull_request);
  const link = webLink(pull);
  const head = said(card.head_sha);
  const place = [said(card.repository), head && `commit ${head.slice(0, 7)}`].filter(Boolean).join(" · ");

  async function answer(kind: "approve" | "reject") {
    setSent(kind);
    setError(null);
    const body = { ...(note.trim() ? { reason: note.trim() } : {}), request: run.approval_request };
    try {
      onUpdate(await (kind === "approve" ? approveWorkflowRun(run.id, body) : rejectWorkflowRun(run.id, body)));
    } catch (e) {
      setError(String((e as Error)?.message ?? e));
    } finally {
      // The run may wait with the same request again: the card stays, and so must its buttons.
      setSent(null);
    }
  }

  return (
    <section aria-label="Carrier needs you" className="rounded-lg border border-amber-700/60 bg-amber-950/30 px-4 py-4 space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-amber-300 flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" aria-hidden />
          Carrier needs you
        </h3>
        {(place || link) && (
          <p className="mt-1 text-[11px] text-slate-400">
            {place}
            {link && (
              <a href={link} target="_blank" rel="noreferrer" className="ml-2 inline-flex items-center gap-1 text-sky-300 hover:underline">
                Open pull request <ExternalLink className="w-3 h-3" aria-hidden />
              </a>
            )}
          </p>
        )}
      </div>
      {said(card.question) && (
        <div>
          <p className="text-xs font-medium text-slate-300">What is in the way</p>
          <div className="mt-1 text-xs text-slate-200"><Markdown>{said(card.question)}</Markdown></div>
        </div>
      )}
      <SolutionText value={card} />
      {diff && <Diff text={diff} />}
      {said(card.notification_error) && (
        <p role="note" className="text-[11px] text-amber-200">
          Nobody was told in Slack: {said(card.notification_error)}
        </p>
      )}
      <div>
        <label htmlFor={`note-${run.id}`} className="text-xs font-medium text-slate-300">Note (optional)</label>
        <textarea
          id={`note-${run.id}`}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
          className="mt-1 w-full bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-xs text-slate-200 focus:outline-hidden focus:border-sky-500"
        />
      </div>
      {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => answer("approve")}
          disabled={sent !== null}
          className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold transition-colors disabled:opacity-50"
        >
          <CheckCircle className="w-3.5 h-3.5" aria-hidden />
          {sent === "approve" ? "Sending…" : apply}
        </button>
        <button
          type="button"
          onClick={() => answer("reject")}
          disabled={sent !== null}
          className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg bg-red-800 hover:bg-red-700 text-white text-xs font-semibold transition-colors disabled:opacity-50"
        >
          <XCircle className="w-3.5 h-3.5" aria-hidden />
          {sent === "reject" ? "Sending…" : "Reject"}
        </button>
      </div>
    </section>
  );
}

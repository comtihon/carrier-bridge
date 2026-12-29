"use client";

import { useEffect, useRef } from "react";
import { BotMessageSquare, Loader2, Send, Square } from "lucide-react";
import { useChatUsage } from "@/hooks/useChatThreads";
import type { ChatThread } from "@/lib/chatApi";
import type { ThreadMessage } from "@/lib/chatSessions";
import { ContextQuestionsMessage, WorkflowStartedCard } from "../ChatPanel";
import { Markdown } from "../Markdown";
import { useScreenState, useShellNav } from "../shell/nav";
import { useChatSessions, useThreadSession } from "./chatContext";
import { ThreadStatusBadge } from "./ThreadStatusBadge";
import { threadTitle } from "./ThreadList";
import { UsageNotice } from "./UsageNotice";

/** One conversation. Shows what `ChatSessions` does; leaving it stops nothing. */
export function ThreadView({ thread, actions }: {
  thread: ChatThread;
  /** At the end of the header. */
  actions?: React.ReactNode;
}) {
  const sessions = useChatSessions();
  const session = useThreadSession(thread.id);
  const { messages, streaming, loading, loadError, status, refused } = session;
  const nav = useShellNav();
  const { id, updated_at } = thread;

  useEffect(() => { sessions.sync({ id, updated_at }); }, [sessions, id, updated_at, status, streaming]);

  // Follow the answer, unless the reader scrolled up.
  const listRef = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  useEffect(() => {
    const el = listRef.current;
    if (el && follow.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const elsewhere = thread.status === "working" && !streaming;
  const last = messages[messages.length - 1];
  return (
    <section aria-label="Chat" className="flex-1 min-w-0 min-h-0 flex flex-col">
      <header className="flex items-center gap-3 px-4 py-2.5 border-b border-slate-800 shrink-0">
        <h2 className="text-sm font-semibold text-white truncate" title={threadTitle(thread)}>{threadTitle(thread)}</h2>
        <ThreadStatusBadge status={thread.status} error={thread.error} />
        <span className="flex-1" />
        {actions}
      </header>

      <div ref={listRef} className="flex-1 overflow-y-auto px-4 py-4"
        onScroll={(e) => {
          const el = e.currentTarget;
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}>
        <div className="max-w-3xl mx-auto space-y-4">
          {messages.length === 0 && loading && (
            <p role="status" className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin" />Loading the conversation…
            </p>
          )}
          {messages.length === 0 && !loading && !loadError && (
            <p className="py-8 text-center text-xs text-slate-500">
              Ask to start a workflow, to check on a run, or to build or change a workflow.
            </p>
          )}
          {loadError && (
            <p role="alert" className="text-center text-xs text-red-400">
              Could not load the conversation: {loadError}{" "}
              <button type="button" onClick={() => void sessions.load(id)} className="text-sky-400 hover:underline">Try again</button>
            </p>
          )}
          {messages.map((message) => (
            <Message key={message.id} message={message}
              onOpenRun={(runId) => nav.openItem({ kind: "run", id: runId })}
              onAnswer={(answers) => void sessions.answer(id, message.id, answers)} />
          ))}
          {streaming && (
            <p role="status" className="text-[11px] text-slate-500">
              The agent is working. You can open other threads and panels meanwhile; closing or reloading this browser tab stops it.
            </p>
          )}
          {elsewhere && (
            <p role="status" className="text-[11px] text-yellow-300">
              The agent is working on this thread in another browser tab. Its answer appears here when it is stored.
            </p>
          )}
          {thread.status === "failed" && !last?.error && (
            <p role="alert" className="text-xs text-red-300">
              The last answer ended early{thread.error ? `: ${thread.error}` : "."} Send a message to go on.
            </p>
          )}
        </div>
      </div>

      <Composer threadId={id} streaming={streaming} refused={refused} />
    </section>
  );
}

function Composer({ threadId, streaming, refused }: {
  threadId: string;
  streaming: boolean;
  refused: { text: string; reason: string } | null;
}) {
  const sessions = useChatSessions();
  const blocked = useChatUsage()?.blocked ?? false;
  const [input, setInput] = useScreenState(`copilot.input.${threadId}`, "");

  useEffect(() => {
    if (!refused?.text) return;
    if (!input) setInput(refused.text);
    sessions.refusedTextTaken(threadId);
  }, [refused, input, setInput, sessions, threadId]);

  function submit(e: React.SyntheticEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || streaming || blocked) return;
    setInput("");
    void sessions.send(threadId, text);
  }

  return (
    <div className="border-t border-slate-800 px-4 py-3 shrink-0">
      <div className="max-w-3xl mx-auto space-y-2">
        <UsageNotice />
        {refused && !blocked && <p role="alert" className="text-xs text-red-300">{refused.reason}</p>}
        <form onSubmit={submit} className="flex gap-2 items-end">
          <textarea aria-label="Message" value={input} rows={1} disabled={blocked}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) submit(e); }}
            placeholder={blocked ? "The chat limit is used up" : "Ask me anything…"}
            className="flex-1 min-w-0 resize-none field-sizing-content bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-hidden focus:border-sky-500 max-h-48 overflow-y-auto disabled:opacity-60" />
          {streaming ? (
            <button type="button" onClick={() => sessions.stop(threadId)} title="Stop the answer" aria-label="Stop the answer"
              className="p-2 rounded-xl bg-red-800 hover:bg-red-700 text-white transition-colors shrink-0">
              <Square className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button type="submit" disabled={!input.trim() || blocked} title="Send" aria-label="Send"
              className="p-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed shrink-0">
              <Send className="w-3.5 h-3.5" />
            </button>
          )}
        </form>
      </div>
    </div>
  );
}

function Message({ message, onOpenRun, onAnswer }: {
  message: ThreadMessage;
  onOpenRun: (runId: string) => void;
  onAnswer: (answers: Record<string, string>) => void;
}) {
  const { role, content, streaming, tools, runs, questions, error } = message;
  if (role === "user") {
    return (
      <div className="flex justify-end">
        <p className="max-w-[85%] rounded-2xl rounded-tr-sm bg-sky-600 px-3 py-2 text-xs leading-relaxed text-white whitespace-pre-wrap wrap-break-word">{content}</p>
      </div>
    );
  }
  return (
    <div className="flex gap-2">
      <div aria-hidden className="w-6 h-6 rounded-full bg-sky-900 border border-sky-700 flex items-center justify-center shrink-0 mt-0.5">
        <BotMessageSquare className="w-3.5 h-3.5 text-sky-400" />
      </div>
      <div className="flex-1 min-w-0 space-y-2">
        {content && (
          <div className="w-fit max-w-full rounded-2xl rounded-tl-sm bg-slate-800 px-3 py-2 wrap-break-word"><Markdown>{content}</Markdown></div>
        )}
        {streaming && <span aria-hidden className="inline-block w-1.5 h-3 rounded-xs bg-slate-400 motion-safe:animate-pulse" />}
        {tools && <p className="text-[10px] text-slate-500">Used {tools.join(", ")}</p>}
        {runs?.map((run) => (
          <WorkflowStartedCard key={run.run_id} workflow_name={run.workflow_name} run_id={run.run_id} onView={onOpenRun} />
        ))}
        {questions && (
          <ContextQuestionsMessage questions={questions.list} submitted={!!questions.answers}
            submittedAnswers={questions.answers} onSubmit={onAnswer} />
        )}
        {error && <p role="alert" className="text-xs text-red-300 wrap-break-word">{error}</p>}
      </div>
    </div>
  );
}

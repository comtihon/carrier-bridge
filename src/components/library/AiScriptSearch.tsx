"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, SendHorizontal, Sparkles, X } from "lucide-react";
import { askForScripts, type AiSearchAnswer, type AiSearchTurn } from "@/lib/libraryApi";

/** What was said; an answer brings the scripts it found. */
type Turn = AiSearchTurn & { scripts?: AiSearchAnswer["scripts"] };

/** A small chat that finds scripts by what they do. Follow-up questions know the earlier ones. */
export function AiScriptSearch({ onOpen, onClose }: {
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => { inputRef.current?.focus(); }, []);
  useEffect(() => { endRef.current?.scrollIntoView?.({ block: "nearest" }); }, [turns, busy, error]);

  async function ask(e: React.FormEvent) {
    e.preventDefault();
    const question = text.trim();
    if (!question || busy) return;
    const asked: Turn[] = [...turns, { role: "user", content: question }];
    setTurns(asked);
    setText("");
    setError(null);
    setBusy(true);
    try {
      const { answer, scripts } = await askForScripts(asked.map(({ role, content }) => ({ role, content })));
      setTurns([...asked, { role: "assistant", content: answer, scripts }]);
    } catch (err) {
      // The question goes back into the field, to be sent again.
      setTurns(turns);
      setText(question);
      setError(err instanceof Error ? err.message : "The search failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="AI search" onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}
      className="mx-2 mt-2 flex max-h-[50%] max-w-2xl shrink-0 flex-col rounded-xl border border-violet-800/70 bg-slate-900">
      <div className="flex items-center gap-2 border-b border-slate-800 px-3 py-1.5">
        <Sparkles className="w-3.5 h-3.5 text-violet-400" aria-hidden />
        <h3 className="flex-1 text-[11px] font-semibold text-slate-200">Find a script by what it does</h3>
        <button type="button" onClick={onClose} title="Close AI search" aria-label="Close AI search"
          className="p-1 rounded-sm text-slate-500 hover:bg-slate-800 hover:text-slate-200">
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-2 text-xs" aria-live="polite">
        {turns.map((turn, i) => (turn.role === "user" ? (
          <p key={i} className="ml-auto w-fit max-w-[85%] rounded-lg bg-violet-900/50 px-2.5 py-1.5 text-violet-100">{turn.content}</p>
        ) : (
          <div key={i} className="space-y-1.5">
            <p className="text-slate-300 whitespace-pre-wrap">{turn.content}</p>
            {!!turn.scripts?.length && (
              <ul className="space-y-1">
                {turn.scripts.map((script) => (
                  <li key={script.id}>
                    <button type="button" onClick={() => onOpen(script.id)}
                      className="block w-full rounded-lg border border-slate-800 bg-slate-950/50 px-2.5 py-1.5 text-left hover:border-amber-700">
                      <span className="block truncate font-semibold text-amber-200">{script.name || script.id}</span>
                      {script.why && <span className="block text-[11px] text-slate-400">{script.why}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )))}
        {busy && <p className="flex items-center gap-1.5 text-slate-500"><Loader2 className="w-3 h-3 animate-spin motion-reduce:animate-none" />Searching…</p>}
        {error && <p role="alert" className="text-red-400">{error}</p>}
        <div ref={endRef} />
      </div>
      <form onSubmit={(e) => void ask(e)} className="flex items-center gap-1.5 border-t border-slate-800 p-2">
        <input ref={inputRef} value={text} onChange={(e) => setText(e.target.value)} aria-label="Describe the script"
          placeholder={turns.length ? "Ask a follow-up…" : "e.g. turns a CSV into JSON"}
          className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:border-violet-500 focus:outline-hidden" />
        <button type="submit" disabled={busy || !text.trim()} aria-label="Ask" title="Ask"
          className="rounded-lg bg-violet-700 p-1.5 text-white hover:bg-violet-600 disabled:opacity-40">
          <SendHorizontal className="w-3.5 h-3.5" />
        </button>
      </form>
    </section>
  );
}

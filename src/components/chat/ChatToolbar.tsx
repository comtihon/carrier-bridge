import { ArrowLeft } from "lucide-react";

export const toolCls = "flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1 text-xs text-slate-400 hover:bg-slate-800 hover:text-white transition-colors";

/** Over a chat: the way back to the list, and what can be done with it. */
export function ChatToolbar({ onBack, children }: { onBack: () => void; children?: React.ReactNode }) {
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-slate-800 bg-slate-900/60 px-2 py-1">
      <button type="button" onClick={onBack} className={toolCls}>
        <ArrowLeft className="h-3.5 w-3.5" />All chats
      </button>
      <span className="flex-1" />
      {children}
    </div>
  );
}

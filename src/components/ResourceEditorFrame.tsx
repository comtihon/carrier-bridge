"use client";

import { useRef, useState } from "react";
import { X } from "lucide-react";

/** Where a resource editor is hosted. */
export type EditorSurface = "modal" | "center";

/**
 * Chrome shared by the resource editors — one form, two hosts.
 *
 * Opened from the dock, a resource fills the main window, so it can be read
 * against the canvas it configures and stays put while the author looks
 * elsewhere. Opened from the canvas palette it still floats, because there the
 * author is part-way through wiring a node and has to come back to it.
 *
 * Only the frame branches on that: the fields, the validation and the save path
 * stay single-sourced, which is the whole point of hosting them here.
 */
export function ResourceEditorFrame({
  surface,
  title,
  subtitle,
  icon,
  onSubmit,
  onClose,
  initialWidth = 512,
  minWidth = 380,
  readOnly = false,
  access,
  aside,
  footer,
  children,
}: {
  surface: EditorSurface;
  title: string;
  /** The resource's id, shown under the title in the main window. */
  subtitle?: string | null;
  icon?: React.ReactNode;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
  /** Overlay only — the main window is sized by the layout. */
  initialWidth?: number;
  minWidth?: number;
  /**
   * The caller may look but not change it (someone else's resource). Every
   * control in the form is disabled and submitting does nothing; the close
   * button lives outside the form and keeps working.
   */
  readOnly?: boolean;
  /**
   * Above the fields and outside `readOnly`: who can see and use the resource.
   * Someone who may not edit it can still be the one who shares it (a team
   * admin), so these controls decide their own enablement.
   */
  access?: React.ReactNode;
  /**
   * The right column, for what needs the room: a prompt, a list of operations.
   * Beside the fields when the editor is wide enough, below them otherwise.
   */
  aside?: React.ReactNode;
  /** With `aside`: errors and buttons, below both columns and always in view. */
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  const [size, setSize] = useState<{ w: number; h: number | string }>(
    // 0 = as high as its content; columns that scroll on their own need a height.
    { w: initialWidth, h: aside ? "85vh" : 0 },
  );
  const dragRef = useRef<{ startX: number; startY: number; startW: number; startH: number } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  function onResizeStart(e: React.MouseEvent) {
    e.preventDefault();
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragRef.current = { startX: e.clientX, startY: e.clientY, startW: rect.width, startH: rect.height };
    function onMove(ev: MouseEvent) {
      if (!dragRef.current) return;
      setSize({
        w: Math.max(minWidth, dragRef.current.startW + (ev.clientX - dragRef.current.startX)),
        h: Math.max(400, dragRef.current.startH + (ev.clientY - dragRef.current.startY)),
      });
    }
    function onUp() {
      dragRef.current = null;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    }
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  const submit = readOnly ? (e: React.FormEvent) => e.preventDefault() : onSubmit;
  const fields = readOnly
    ? <fieldset disabled className="space-y-4 min-w-0">{children}</fieldset>
    : children;
  const body = access ? <>{access}{fields}</> : fields;
  // Measured on the editor itself: open panels can leave it narrow on a wide screen.
  const columns = aside && (
    <form onSubmit={submit} className="@container flex-1 min-h-0 flex flex-col">
      <div className="flex-1 min-h-0 overflow-y-auto @3xl:overflow-hidden flex flex-col @3xl:grid @3xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] @3xl:grid-rows-[minmax(0,1fr)]">
        <div className="shrink-0 px-6 py-4 space-y-4 @3xl:overflow-y-auto @3xl:border-r border-slate-800">{body}</div>
        <fieldset disabled={readOnly} className="min-w-0 shrink-0 min-h-96 @3xl:min-h-0 px-6 py-4 flex flex-col @3xl:overflow-y-auto">
          {aside}
        </fieldset>
      </div>
      {footer && <div className="shrink-0 border-t border-slate-800 px-6 py-3 space-y-2">{footer}</div>}
    </form>
  );

  if (surface === "center") {
    return (
      <div className="flex-1 flex flex-col overflow-hidden">
        <div className="flex items-center gap-3 px-6 py-4 border-b border-slate-800 shrink-0">
          {icon}
          <div className="flex-1 min-w-0">
            <p className="text-sm font-bold text-white truncate">{title}</p>
            {subtitle && <p className="text-[10px] text-slate-500 font-mono truncate">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} title="Close editor" aria-label="Close editor"
            className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-500 hover:text-slate-200 transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>
        {/* The form scrolls, so the fields keep their modal layout unchanged. */}
        {columns || (
          <form onSubmit={submit} className="flex-1 overflow-y-auto px-6 py-4 space-y-4 max-w-3xl">
            {body}
          </form>
        )}
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
      <div
        ref={containerRef}
        style={{ width: size.w, ...(size.h ? { height: size.h } : {}) }}
        className="relative max-w-full bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl max-h-[90vh] flex flex-col"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 shrink-0">
          <h2 className="text-sm font-semibold text-white">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close editor"
            className="p-1 rounded-sm hover:bg-slate-800 text-slate-400 hover:text-white transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        {columns || (
          <form onSubmit={submit} className="p-5 space-y-4 overflow-y-auto flex-1">
            {body}
          </form>
        )}

        {/* resize handle — bottom-right corner */}
        <div
          onMouseDown={onResizeStart}
          className="absolute bottom-0 right-0 w-4 h-4 cursor-se-resize"
          style={{ borderBottomRightRadius: "1rem" }}
        >
          <svg viewBox="0 0 16 16" className="w-full h-full text-slate-600 opacity-60 hover:opacity-100 transition-opacity">
            <path d="M14 14L6 14M14 14L14 6M14 14L10 14M14 14L14 10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </div>
      </div>
    </div>
  );
}

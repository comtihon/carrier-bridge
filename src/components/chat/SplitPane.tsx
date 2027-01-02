"use client";

import { useRef, useState } from "react";
import { clsx } from "clsx";

const STORAGE_KEY = "carrier-bridge.chat.split";
const DEFAULT = 45;
const MIN = 25;
const MAX = 75;
const clamp = (percent: number) => Math.min(MAX, Math.max(MIN, percent));

function stored(): number {
  if (typeof window === "undefined") return DEFAULT;
  try {
    return clamp(Number(window.localStorage.getItem(STORAGE_KEY)) || DEFAULT);
  } catch {
    return DEFAULT;
  }
}

function store(percent: number) {
  try {
    window.localStorage.setItem(STORAGE_KEY, String(Math.round(percent)));
  } catch {
    // Storage full or blocked: the width lasts this page only.
  }
}

/** Two panes with a divider to drag (or move with the arrow keys); double-click resets it. */
export function SplitPane({ left, right, isRightAlone }: {
  left: React.ReactNode;
  /** Null: the left one has all the room. */
  right: React.ReactNode | null;
  /** There is no room for both: the left one is hidden, and goes on. */
  isRightAlone: boolean;
}) {
  const [percent, setPercent] = useState(stored);
  const boxRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  function set(next: number) {
    setPercent(clamp(next));
    store(clamp(next));
  }
  function stop() {
    if (!dragging.current) return;
    dragging.current = false;
    store(percent);
  }

  return (
    <div ref={boxRef} className="flex-1 min-h-0 flex">
      <div className={clsx("min-w-0", right !== null && isRightAlone ? "hidden" : "flex")}
        style={{ width: right === null ? "100%" : `${percent}%` }}>{left}</div>
      {right !== null && !isRightAlone && <div role="separator" tabIndex={0} aria-orientation="vertical" aria-label="Resize chat and draft"
        aria-valuenow={Math.round(percent)} aria-valuemin={MIN} aria-valuemax={MAX}
        title="Drag to resize, double-click to reset"
        onDoubleClick={() => set(DEFAULT)}
        onKeyDown={(e) => {
          const step = e.key === "ArrowRight" ? 2 : e.key === "ArrowLeft" ? -2 : null;
          if (step !== null) set(percent + step);
          else if (e.key === "Home") set(MIN);
          else if (e.key === "End") set(MAX);
          else if (e.key === "Enter") set(DEFAULT);
          else return;
          e.preventDefault();
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture?.(e.pointerId);
          dragging.current = true;
        }}
        onPointerMove={(e) => {
          const box = boxRef.current?.getBoundingClientRect();
          if (dragging.current && box?.width) setPercent(clamp(((e.clientX - box.left) / box.width) * 100));
        }}
        onPointerUp={stop} onPointerCancel={stop}
        className="w-1.5 shrink-0 cursor-col-resize touch-none select-none bg-slate-800 hover:bg-sky-600/60 active:bg-sky-500 focus-visible:bg-sky-500 focus:outline-hidden transition-colors" />}
      {right !== null && <div className="flex-1 min-w-0 flex">{right}</div>}
    </div>
  );
}

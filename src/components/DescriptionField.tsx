"use client";

import { useId, useRef, useState } from "react";
import { clsx } from "clsx";
import { GripHorizontal } from "lucide-react";
import { dsFieldCls } from "./fieldStyles";

const MIN = 44;
const MAX = 600;
const DEFAULT = 64;
const STEP = 16;

const clamp = (height: number) => Math.min(MAX, Math.max(MIN, Math.round(height)));
const storageKey = (kind: string) => `carrier-bridge.description-height.${kind}`;

function storedHeight(kind: string): number {
  if (typeof window === "undefined") return DEFAULT;
  try {
    const stored = Number(window.localStorage.getItem(storageKey(kind)));
    return Number.isFinite(stored) && stored > 0 ? clamp(stored) : DEFAULT;
  } catch {
    return DEFAULT;
  }
}

function storeHeight(kind: string, height: number): void {
  try {
    window.localStorage.setItem(storageKey(kind), String(height));
  } catch {
    // Storage full or blocked: the height lasts as long as the form.
  }
}

/** A description with a handle to make it higher; the height is remembered per kind of resource. */
export function DescriptionField({ kind, value, onChange, placeholder, hint, disabled }: {
  kind: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  hint?: string;
  disabled?: boolean;
}) {
  const id = useId();
  const [height, setHeight] = useState(() => storedHeight(kind));
  const drag = useRef<{ y: number; height: number } | null>(null);

  const resize = (next: number) => {
    setHeight(clamp(next));
    storeHeight(kind, clamp(next));
  };

  return (
    <div>
      <label htmlFor={id} className="block mb-1.5 text-xs font-medium text-slate-400">
        Description {hint && <span className="text-slate-500 font-normal">{hint}</span>}
      </label>
      <textarea
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        style={{ height }}
        className={clsx(dsFieldCls, "block resize-none")}
      />
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize description"
        aria-controls={id}
        aria-valuemin={MIN}
        aria-valuemax={MAX}
        aria-valuenow={height}
        tabIndex={0}
        title="Drag to resize, double-click to reset"
        onPointerDown={(e) => {
          e.preventDefault();
          drag.current = { y: e.clientY, height };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (drag.current) resize(drag.current.height + e.clientY - drag.current.y);
        }}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
        onDoubleClick={() => resize(DEFAULT)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
          e.preventDefault();
          resize(height + (e.key === "ArrowDown" ? STEP : -STEP));
        }}
        className="flex justify-center py-0.5 rounded-sm cursor-ns-resize touch-none text-slate-600 hover:text-slate-300 focus-visible:text-sky-400 focus:outline-hidden transition-colors"
      >
        <GripHorizontal className="w-4 h-3" aria-hidden />
      </div>
    </div>
  );
}

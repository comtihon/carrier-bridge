"use client";

import { createContext, useContext, useId, useRef } from "react";
import { clsx } from "clsx";
import {
  BotMessageSquare, Boxes, Database, Bot, Hourglass, Laptop, Library, ListOrdered, Pin, PinOff, Radio, ShieldAlert, SquareTerminal, Users, Workflow, X,
} from "lucide-react";
import { DEFAULT_PANEL_WIDTH, MIN_PANEL_WIDTH } from "../shell/panelLayout";

/** Every panel the left dock can show. One at a time, plus the pinned ones. */
export type PanelId =
  | "copilot" | "sessions" | "runs" | "approvals" | "workflows"
  | "agents" | "runners" | "pools" | "concurrency" | "datasources" | "events" | "library" | "teams";

export const PANEL_META: Record<PanelId, {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  accent: string;
}> = {
  copilot:     { label: "Copilot",     icon: BotMessageSquare, accent: "text-sky-400" },
  sessions:    { label: "Agent sessions", icon: SquareTerminal, accent: "text-orange-400" },
  runs:        { label: "Runs",        icon: ListOrdered,      accent: "text-sky-400" },
  approvals:   { label: "Approvals",   icon: ShieldAlert,      accent: "text-amber-400" },
  workflows:   { label: "Workflows",   icon: Workflow,         accent: "text-violet-400" },
  agents:      { label: "Agents",      icon: Bot,              accent: "text-fuchsia-400" },
  runners:     { label: "Runtimes",    icon: Laptop,           accent: "text-teal-400" },
  pools:       { label: "Pools",       icon: Boxes,            accent: "text-teal-300" },
  concurrency: { label: "Concurrency", icon: Hourglass,        accent: "text-violet-300" },
  datasources: { label: "Datasources", icon: Database,         accent: "text-cyan-400" },
  events:      { label: "Events",      icon: Radio,            accent: "text-indigo-400" },
  library:     { label: "Library",     icon: Library,          accent: "text-amber-400" },
  teams:       { label: "Teams",       icon: Users,            accent: "text-emerald-400" },
};

export const PANEL_ORDER: PanelId[] = [
  // Approvals sits next to Runs: a held deletion is a run that stopped, and
  // the badge on it is the one number somebody needs to see without looking.
  // The order here is also the order open panels appear in, left to right.
  "copilot", "sessions", "runs", "approvals", "workflows", "agents", "datasources", "events", "library",
  "runners", "concurrency", "teams",
];

/** Panels that are their own main screen: alone they take all free space (`fillingPanel`). */
export const WIDE_PANELS: ReadonlySet<PanelId> = new Set<PanelId>(["library", "sessions"]);

/** The rail's top group: the work itself (runs, workflows, what they use). */
export const RAIL_TOP: PanelId[] = ["copilot", "sessions", "runs", "approvals", "workflows", "agents", "datasources", "events", "library"];
/**
 * Pinned to the bottom, above the service icons: where agents run (Runtimes,
 * machines and pools) and who is waiting for a slot on them (Concurrency).
 */
export const RAIL_BOTTOM: PanelId[] = ["runners", "concurrency"];
/** Right before Administration, below the service icons: Teams (admins only). */
export const RAIL_TAIL: PanelId[] = ["teams"];

function RailButton({ id, isOpen, badge, alert, onToggle }: {
  id: PanelId;
  isOpen: boolean;
  badge?: number;
  /** Something in it waits for this user: the icon blinks, and says so in words. */
  alert?: string;
  onToggle: (id: PanelId) => void;
}) {
  const alertId = useId();
  const { label, icon: Icon, accent } = PANEL_META[id];
  return (
    <button
      onClick={() => onToggle(id)}
      title={`${isOpen ? "Close" : "Open"} ${label}${alert ? `: ${alert}` : ""}`}
      aria-label={isOpen ? `Close ${label}` : `Open ${label}`}
      aria-describedby={alert ? alertId : undefined}
      aria-pressed={isOpen}
      className={clsx(
        "relative w-9 h-9 rounded-lg flex items-center justify-center transition-colors",
        isOpen
          ? `bg-slate-800 ${accent}`
          : alert
            ? `bg-amber-950/60 ${accent} hover:bg-amber-950`
            : "text-slate-500 hover:text-slate-200 hover:bg-slate-800/60",
      )}
    >
      <Icon className={clsx("w-4 h-4", alert && "animate-pulse motion-reduce:animate-none")} />
      {alert && <span id={alertId} className="sr-only">{alert}</span>}
      {isOpen && (
        <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-r bg-current" />
      )}
      {badge ? (
        <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-amber-500 text-black text-[9px] font-bold flex items-center justify-center">
          {badge}
        </span>
      ) : null}
    </button>
  );
}

function RailSeparator() {
  return <div role="separator" className="w-6 h-px bg-slate-800 my-1 shrink-0" />;
}

/**
 * The always-visible icon rail. Clicking an icon opens or closes its panel.
 *
 * Two groups: the work (top) and the machinery (pinned to the bottom):
 * Runtimes and Concurrency, then the service icons (`footer`), then Teams,
 * then `end` (Administration).
 */
export function DockRail({ open, onToggle, badges, alerts, footer, end, hidden }: {
  open: Set<PanelId>;
  onToggle: (id: PanelId) => void;
  badges?: Partial<Record<PanelId, number>>;
  /** Panels that ask for attention, with the reason, e.g. "3 waiting for you". */
  alerts?: Partial<Record<PanelId, string>>;
  /** Service icons (backend, gbrain, Sentry health) between Concurrency and Teams. */
  footer?: React.ReactNode;
  /** The very bottom of the rail, after Teams: the Administration entry. */
  end?: React.ReactNode;
  /** Panels the caller has no use for (Teams, for anyone but admins; agent sessions where there are none). */
  hidden?: Set<PanelId>;
}) {
  const button = (id: PanelId) => (
    <RailButton key={id} id={id} isOpen={open.has(id)} badge={badges?.[id]} alert={alerts?.[id]} onToggle={onToggle} />
  );
  const tail = RAIL_TAIL.filter((id) => !hidden?.has(id));
  return (
    <nav aria-label="Panels" className="w-11 shrink-0 flex flex-col items-center gap-1 py-2 border-r border-slate-800 bg-slate-900/70 overflow-y-auto">
      <div className="flex flex-col items-center gap-1" data-testid="rail-top">
        {RAIL_TOP.filter((id) => !hidden?.has(id)).map(button)}
      </div>
      <div className="mt-auto flex flex-col items-center gap-1 pt-2" data-testid="rail-bottom">
        <RailSeparator />
        {RAIL_BOTTOM.filter((id) => !hidden?.has(id)).map(button)}
        {footer && (
          <>
            <RailSeparator />
            {footer}
          </>
        )}
        {(tail.length > 0 || end) && <RailSeparator />}
        {tail.map(button)}
        {end}
      </div>
    </nav>
  );
}

/** What the dock tells its panels: pins, widths, and the way to a panel's main screen. */
export interface DockLayout {
  isPinned: (id: PanelId) => boolean;
  togglePin: (id: PanelId) => void;
  /** Show the panel's own main screen in the main area. */
  showScreen: (id: PanelId) => void;
  /** The panel that fills the main area; it has no width of its own then. */
  filling: PanelId | null;
  widthOf: (id: PanelId) => number;
  maxWidth: number;
  startResize: () => void;
  /** Pixels wider (or narrower) than when `startResize` was called. */
  resizeBy: (id: PanelId, delta: number) => void;
  endResize: () => void;
  resetWidth: (id: PanelId) => void;
}

/** Null outside the Dashboard (tests): panels then have a fixed width and no pin. */
export const DockContext = createContext<DockLayout | null>(null);

/** Keeps the panel open when another one is opened. */
export function PanelPinButton({ id }: { id: PanelId }) {
  const dock = useContext(DockContext);
  if (!dock) return null;
  const pinned = dock.isPinned(id);
  const { label } = PANEL_META[id];
  const Icon = pinned ? PinOff : Pin;
  return (
    <button
      type="button"
      onClick={() => dock.togglePin(id)}
      aria-pressed={pinned}
      aria-label={`Pin ${label}`}
      title={pinned ? `Unpin ${label}` : `Pin ${label}: keep it open when another panel is opened`}
      className={clsx(
        "p-1 rounded-sm hover:bg-slate-800 transition-colors",
        pinned ? "text-sky-400 hover:text-sky-300" : "text-slate-500 hover:text-slate-200",
      )}
    >
      <Icon className="w-3.5 h-3.5" />
    </button>
  );
}

/** Pixels an arrow key moves the edge; with Shift, four times as many. */
const KEY_STEP = 16;

/** The panel's right edge: drag it, or focus it and use the arrow keys. Double-click resets the width. */
function PanelResizeHandle({ id }: { id: PanelId }) {
  const dock = useContext(DockContext);
  const startX = useRef<number | null>(null);
  if (!dock) return null;
  const width = dock.widthOf(id);

  function onKeyDown(e: React.KeyboardEvent) {
    if (!dock) return;
    const step = e.shiftKey ? KEY_STEP * 4 : KEY_STEP;
    const delta = e.key === "ArrowRight" ? step
      : e.key === "ArrowLeft" ? -step
      : e.key === "Home" ? MIN_PANEL_WIDTH - width
      : e.key === "End" ? dock.maxWidth - width
      : null;
    if (e.key === "Enter") dock.resetWidth(id);
    else if (delta !== null) { dock.startResize(); dock.resizeBy(id, delta); dock.endResize(); }
    else return;
    e.preventDefault();
  }

  const stop = () => {
    if (startX.current === null) return;
    startX.current = null;
    dock.endResize();
  };

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={`Resize ${PANEL_META[id].label}`}
      aria-valuenow={width}
      aria-valuemin={MIN_PANEL_WIDTH}
      aria-valuemax={dock.maxWidth}
      title="Drag to resize, double-click to reset"
      onKeyDown={onKeyDown}
      onDoubleClick={() => dock.resetWidth(id)}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        startX.current = e.clientX;
        dock.startResize();
      }}
      onPointerMove={(e) => { if (startX.current !== null) dock.resizeBy(id, e.clientX - startX.current); }}
      onPointerUp={stop}
      onPointerCancel={stop}
      className="absolute inset-y-0 right-0 z-10 w-1.5 cursor-col-resize touch-none select-none hover:bg-sky-600/60 active:bg-sky-500 focus-visible:bg-sky-500 focus:outline-hidden transition-colors"
    />
  );
}

/** Chrome shared by every dock panel: header, pin and close buttons, resizable edge, scrollable body. */
export function PanelShell({ id, onClose, actions, children, bare = false, hidden = false }: {
  id: PanelId;
  onClose: () => void;
  actions?: React.ReactNode;
  children: React.ReactNode;
  /** Panels that draw their own header (Copilot) opt out of this one, and place `PanelPinButton` themselves. */
  bare?: boolean;
  /** Closed, but kept mounted so that what it is doing goes on (Copilot's answer). */
  hidden?: boolean;
}) {
  const dock = useContext(DockContext);
  const { label, icon: Icon, accent } = PANEL_META[id];
  const fills = dock?.filling === id;
  return (
    <aside aria-label={label} style={fills ? undefined : { width: dock?.widthOf(id) ?? DEFAULT_PANEL_WIDTH }}
      className={clsx(
        "relative h-full flex-col border-r border-slate-800 bg-slate-900/50 overflow-hidden",
        fills ? "flex-1 min-w-64 md:min-w-140" : "shrink-0", hidden ? "hidden" : "flex",
      )}>
      {!bare && (
        <div className="flex items-center gap-2 px-3 py-3 border-b border-slate-800 shrink-0">
          <Icon className={clsx("w-4 h-4", accent)} />
          {dock ? (
            <button type="button" onClick={() => dock.showScreen(id)} title={`Show the ${label} main screen`}
              className="text-xs font-bold text-white flex-1 min-w-0 text-left truncate hover:text-sky-300 transition-colors">
              {label}
            </button>
          ) : (
            <span className="text-xs font-bold text-white flex-1 truncate">{label}</span>
          )}
          {actions}
          <PanelPinButton id={id} />
          <button
            onClick={onClose}
            title={`Close ${label}`}
            className="p-1 rounded-sm hover:bg-slate-800 text-slate-500 hover:text-slate-200 transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">{children}</div>
      {!fills && <PanelResizeHandle id={id} />}
    </aside>
  );
}

/**
 * A panel's chrome when it stands alone in the dock, or a titled section when
 * it is embedded in another panel (Runtimes shows machines and pools together).
 */
export function PanelOrSection({ id, onClose, actions, embedded, title, children }: {
  id: PanelId;
  onClose: () => void;
  actions?: React.ReactNode;
  embedded?: boolean;
  title: string;
  children: React.ReactNode;
}) {
  if (!embedded) return <PanelShell id={id} onClose={onClose} actions={actions}>{children}</PanelShell>;
  return (
    <section className="flex flex-col border-b border-slate-800" data-testid={`section-${id}`}>
      <div className="flex items-center gap-2 px-3 pt-3 pb-1">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 flex-1">{title}</span>
        {actions}
      </div>
      {children}
    </section>
  );
}

"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { ModalShell } from "../IntegrationWorkflows";

/**
 * Unsaved edits ask before they are lost.
 *
 * Every editor registers a check with one of the hooks below. Whoever is about
 * to close, replace or leave an editor wraps that step in `guard()`: it runs
 * at once when nothing is unsaved, and after an in-app question otherwise.
 */

interface UnsavedChangesApi {
  register: (isDirty: () => boolean) => () => void;
  guard: (leave: () => void) => void;
}

const UnsavedChangesContext = createContext<UnsavedChangesApi>({
  register: () => () => {},
  guard: (leave) => leave(),
});

export function UnsavedChangesProvider({ children }: { children: React.ReactNode }) {
  const checks = useRef(new Set<() => boolean>());
  const [pending, setPending] = useState<(() => void) | null>(null);

  const api = useMemo<UnsavedChangesApi>(() => ({
    register: (isDirty) => {
      const registered = checks.current;
      registered.add(isDirty);
      return () => { registered.delete(isDirty); };
    },
    guard: (leave) => {
      if ([...checks.current].some((isDirty) => isDirty())) setPending(() => leave);
      else leave();
    },
  }), []);

  return (
    <UnsavedChangesContext.Provider value={api}>
      {children}
      {pending && (
        <DiscardDialog onKeep={() => setPending(null)} onDiscard={() => { setPending(null); pending(); }} />
      )}
    </UnsavedChangesContext.Provider>
  );
}

function DiscardDialog({ onKeep, onDiscard }: { onKeep: () => void; onDiscard: () => void }) {
  const keepRef = useRef<HTMLButtonElement>(null);
  // ModalShell notes the opener first, so focus returns to it afterwards.
  useEffect(() => { keepRef.current?.focus(); }, []);
  return (
    <ModalShell title="Discard unsaved changes?" onClose={onKeep}>
      <p className="text-xs text-slate-400">
        What is open has changes that are not saved. They are lost if you leave it now.
      </p>
      <div className="flex justify-end gap-2">
        <button ref={keepRef} type="button" onClick={onKeep}
          className="px-3 py-1.5 text-xs rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700 transition-colors">
          Keep editing
        </button>
        <button type="button" onClick={onDiscard}
          className="px-3 py-1.5 text-xs rounded-lg bg-red-700 text-white hover:bg-red-600 transition-colors">
          Discard changes
        </button>
      </div>
    </ModalShell>
  );
}

/** `guard(leave)`: run `leave` now, or once the user agreed to lose their edits. */
export function useUnsavedGuard(): UnsavedChangesApi["guard"] {
  return useContext(UnsavedChangesContext).guard;
}

/** For a form that already knows whether it holds unsaved edits. */
export function useUnsavedFlag(dirty: boolean): void {
  const { register } = useContext(UnsavedChangesContext);
  useEffect(() => (dirty ? register(() => true) : undefined), [dirty, register]);
}

export interface UnsavedChanges {
  /** Call when a save starts; call the result when it succeeded. Edits made meanwhile stay unsaved. */
  capture: () => () => void;
  isDirty: () => boolean;
  /** Take the state of the next render as the stored one (a reload or a change of form, not an edit). */
  rebaseline: () => void;
}

/**
 * For an editor whose state is spread over many fields: `snapshot` returns
 * everything a save would store. It is compared with the state at mount only
 * when somebody is about to leave, so typing costs nothing.
 */
export function useUnsavedChanges(snapshot: () => unknown, enabled = true): UnsavedChanges {
  const { register } = useContext(UnsavedChangesContext);
  const latest = useRef(snapshot);
  const baseline = useRef<string | null>(null);

  // No dependencies: every render brings a new `snapshot` closure.
  useEffect(() => {
    latest.current = snapshot;
    baseline.current ??= JSON.stringify(snapshot());
  });

  const isDirty = useCallback(
    () => baseline.current !== null && JSON.stringify(latest.current()) !== baseline.current,
    [],
  );
  useEffect(() => (enabled ? register(isDirty) : undefined), [enabled, register, isDirty]);

  return useMemo(() => ({
    isDirty,
    capture: () => {
      const state = JSON.stringify(latest.current());
      return () => { baseline.current = state; };
    },
    rebaseline: () => { baseline.current = null; },
  }), [isDirty]);
}

/**
 * The same for the workflow editors, which hand a save to their parent and
 * learn of its success by getting the stored `workflow` back.
 */
export function useUnsavedWorkflow(snapshot: () => unknown, workflow: unknown, enabled: boolean) {
  const unsaved = useUnsavedChanges(snapshot, enabled);
  const saved = useRef<(() => void) | null>(null);
  useEffect(() => {
    saved.current?.();
    saved.current = null;
  }, [workflow]);
  const saveStarted = useCallback(() => { saved.current = unsaved.capture(); }, [unsaved]);
  return useMemo(() => ({ ...unsaved, saveStarted }), [unsaved, saveStarted]);
}

/**
 * Which open forms have unsaved edits, and an action waiting for the user to
 * confirm discarding them (switching branch/year, leaving the page).
 * The confirmation dialog lives in the app shell (UnsavedChangesGuard).
 */
import { createContext, useContext, useEffect, useId } from "react";
import { create } from "zustand";

type UnsavedState = {
  dirty: ReadonlySet<string>;
  /** Waiting for "discard changes?"; null when nothing is pending. */
  pending: (() => void) | null;
  setDirty: (id: string, dirty: boolean) => void;
  request: (action: () => void) => void;
  confirm: () => void;
  dismiss: () => void;
};

export const useUnsavedChanges = create<UnsavedState>()((set, get) => ({
  dirty: new Set(),
  pending: null,
  setDirty: (id, dirty) => {
    const current = get().dirty;
    if (current.has(id) === dirty) return;
    const next = new Set(current);
    if (dirty) next.add(id);
    else next.delete(id);
    set({ dirty: next });
  },
  request: (action) => {
    if (get().dirty.size === 0) action();
    else set({ pending: action });
  },
  confirm: () => {
    const action = get().pending;
    set({ pending: null });
    action?.();
  },
  dismiss: () => set({ pending: null }),
}));

export const hasUnsavedChanges = (): boolean =>
  useUnsavedChanges.getState().dirty.size > 0;

/** Run `action` now, or after the user agrees to discard unsaved edits. */
export const runDiscardingChanges = (action: () => void): void =>
  useUnsavedChanges.getState().request(action);

/**
 * A container (a Sheet) that wants to know whether the forms inside it are
 * dirty, apart from the global set. Provided by SheetPanel.
 */
export type UnsavedScope = { setDirty: (id: string, dirty: boolean) => void };

// eslint-disable-next-line react-refresh/only-export-components
export const UnsavedScopeContext = createContext<UnsavedScope | null>(null);

/** Registers a form's dirty state while it is mounted. */
export function useTrackUnsaved(isDirty: boolean): void {
  const id = useId();
  const setDirty = useUnsavedChanges((s) => s.setDirty);
  const scope = useContext(UnsavedScopeContext);
  useEffect(() => {
    setDirty(id, isDirty);
    scope?.setDirty(id, isDirty);
    return () => {
      setDirty(id, false);
      scope?.setDirty(id, false);
    };
  }, [id, isDirty, setDirty, scope]);
}

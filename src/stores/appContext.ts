/**
 * UI context only: who is acting (mock mode), which branch and academic
 * year are selected. Never put server data here; that lives in TanStack Query.
 */
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { Id } from "@/shared/schemas";

export const ALL_BRANCHES = "all" as const;
export type BranchSelection = Id | typeof ALL_BRANCHES;

type AppContextState = {
  /** Mock/dev only. With the real API the user comes from the session. */
  currentUserId: Id | null;
  /** null until resolved against the branches the user can access. */
  branch: BranchSelection | null;
  academicYearId: Id | null;
  setCurrentUser: (id: Id) => void;
  setBranch: (branch: BranchSelection) => void;
  setAcademicYear: (id: Id) => void;
};

export const useAppContext = create<AppContextState>()(
  persist(
    (set, get) => ({
      currentUserId: null,
      branch: null,
      academicYearId: null,
      setCurrentUser: (id) => {
        if (get().currentUserId === id) return;
        // Branch access differs per user: force re-resolution.
        set({ currentUserId: id, branch: null });
      },
      setBranch: (branch) => set({ branch }),
      setAcademicYear: (academicYearId) => set({ academicYearId }),
    }),
    {
      name: "tabshora.context",
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: ({ currentUserId, branch, academicYearId }) => ({
        currentUserId,
        branch,
        academicYearId,
      }),
    },
  ),
);

/** Branch filter as services expect it: null = every accessible branch. */
export const toBranchFilter = (branch: BranchSelection | null): Id | null =>
  branch === null || branch === ALL_BRANCHES ? null : branch;

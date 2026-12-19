/** Layout preferences of this browser. UI state only. */
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

type UiState = {
  /** Desktop sidebar shows icons only. */
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
  /** Users who dismissed the finished setup card (per browser). */
  setupHiddenFor: string[];
  hideSetup: (userId: string) => void;
  /** The thermal printer tip was shown once (paper 80 mm, no header/footer). */
  thermalTipSeen: boolean;
  markThermalTipSeen: () => void;
};

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      sidebarCollapsed: false,
      toggleSidebar: () =>
        set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
      setupHiddenFor: [],
      hideSetup: (userId) =>
        set((s) => ({
          setupHiddenFor: [...new Set([...s.setupHiddenFor, userId])],
        })),
      thermalTipSeen: false,
      markThermalTipSeen: () => set({ thermalTipSeen: true }),
    }),
    {
      name: "tabshora.ui",
      version: 1,
      storage: createJSONStorage(() => localStorage),
    },
  ),
);

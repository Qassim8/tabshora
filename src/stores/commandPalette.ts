import { create } from "zustand";

/** Whether the Ctrl+K search is open (so the dashboard can open it too). */
type PaletteState = { open: boolean; setOpen: (open: boolean) => void };

export const useCommandPalette = create<PaletteState>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}));

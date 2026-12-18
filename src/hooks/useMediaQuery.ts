import { useSyncExternalStore } from "react";

/** True while the media query matches (false where matchMedia is missing). */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      if (typeof window.matchMedia !== "function") return () => {};
      const mql = window.matchMedia(query);
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    },
    () =>
      typeof window.matchMedia === "function" &&
      window.matchMedia(query).matches,
    () => false,
  );
}

/** Below Tailwind's `md` (768px): phones, where dialogs replace inline edits. */
export const useIsPhone = () => useMediaQuery("(max-width: 767.98px)");

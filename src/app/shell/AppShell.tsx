import { useEffect } from "react";
import { Outlet, useMatches } from "react-router";
import { UnsavedChangesGuard } from "../guards/UnsavedChangesGuard";
import { useCommandPalette } from "@/stores/commandPalette";
import { CommandPalette } from "./CommandPalette";
import { ContextBar } from "./ContextBar";
import { Sidebar } from "./Sidebar";

export type RouteHandle = { title?: string };

const isHandle = (h: unknown): h is RouteHandle =>
  typeof h === "object" && h !== null && "title" in h;

/** Keeps the tab title in step with the deepest titled route. */
function useDocumentTitle() {
  const matches = useMatches();
  const title = [...matches]
    .reverse()
    .map((m) => (isHandle(m.handle) ? m.handle.title : undefined))
    .find(Boolean);
  useEffect(() => {
    document.title = title ? `${title} | طبشورة` : "طبشورة";
  }, [title]);
}

/** Sidebar + context bar + page. */
export function AppShell() {
  const searchOpen = useCommandPalette((s) => s.open);
  const setSearchOpen = useCommandPalette((s) => s.setOpen);
  useDocumentTitle();

  return (
    <div className="grid min-h-dvh grid-cols-[minmax(0,1fr)] bg-background lg:grid-cols-[auto_minmax(0,1fr)]">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-card px-3 py-2 focus:not-sr-only focus:fixed focus:start-3 focus:top-3"
      >
        انتقل إلى المحتوى
      </a>
      <Sidebar />
      <div className="flex min-w-0 flex-col">
        <ContextBar onOpenSearch={() => setSearchOpen(true)} />
        <main
          id="main"
          tabIndex={-1}
          className="max-w-full min-w-0 flex-1 outline-none"
        >
          <Outlet />
        </main>
      </div>
      <CommandPalette open={searchOpen} onOpenChange={setSearchOpen} />
      <UnsavedChangesGuard />
    </div>
  );
}

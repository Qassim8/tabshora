import { beforeEach, describe, expect, it } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { createQueryClient } from "@/lib/queryClient";
import { setActorProvider } from "@/services";
import { resetDb } from "@/mocks/db";
import type { Seed } from "@/mocks/seed";
import { useAppContext } from "@/stores/appContext";
import { AppContextGate } from "./AppContextGate";

let seed: Seed;

beforeEach(() => {
  seed = resetDb("all");
  setActorProvider(() => useAppContext.getState().currentUserId);
  localStorage.clear();
});

const renderGate = () =>
  render(
    <QueryClientProvider client={createQueryClient()}>
      <AppContextGate>
        <p>الصفحة</p>
      </AppContextGate>
    </QueryClientProvider>,
  );

describe("the context gate with a stored user that no longer matches (DEC-031)", () => {
  it("falls back to the first demo user instead of an error", async () => {
    useAppContext.setState({
      currentUserId: "00000000-0000-4000-8000-000000000000",
      branch: null,
      academicYearId: null,
    });
    renderGate();
    await waitFor(() => expect(screen.getByText("الصفحة")).toBeInTheDocument());
    expect(screen.queryByText(/تعذّر/)).not.toBeInTheDocument();
    const id = useAppContext.getState().currentUserId;
    expect(id).not.toBe("00000000-0000-4000-8000-000000000000");
    expect(id).not.toBeNull();
  });

  it("a stored user who was disabled is replaced the same way", async () => {
    const owner = seed.db.users.find((u) => u.id === seed.users.owner);
    if (owner) owner.isActive = false;
    useAppContext.setState({
      currentUserId: seed.users.owner,
      branch: null,
      academicYearId: null,
    });
    renderGate();
    await waitFor(() => expect(screen.getByText("الصفحة")).toBeInTheDocument());
    expect(useAppContext.getState().currentUserId).not.toBe(seed.users.owner);
  });

  it("a valid stored user is kept", async () => {
    useAppContext.setState({
      currentUserId: seed.users.accountant,
      branch: null,
      academicYearId: null,
    });
    renderGate();
    await waitFor(() => expect(screen.getByText("الصفحة")).toBeInTheDocument());
    expect(useAppContext.getState().currentUserId).toBe(seed.users.accountant);
  });
});

describe("a school with one active branch (DEC-032)", () => {
  it("pins the context to that branch, even for the school-wide owner", async () => {
    const [keep, ...rest] = seed.db.branches;
    for (const b of rest) b.archivedAt = "2026-01-01T00:00:00+00:00";
    useAppContext.setState({
      currentUserId: seed.users.owner,
      branch: "all",
      academicYearId: null,
    });
    renderGate();
    await waitFor(() => expect(screen.getByText("الصفحة")).toBeInTheDocument());
    await waitFor(() =>
      expect(useAppContext.getState().branch).toBe(keep?.id),
    );
  });
});

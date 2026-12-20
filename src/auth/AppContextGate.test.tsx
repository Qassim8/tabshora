import { beforeEach, describe, expect, it } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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

describe("a temporary password (03-auth-security §3)", () => {
  const stored = () =>
    useAppContext.setState({
      currentUserId: seed.users.accountant,
      branch: null,
      academicYearId: null,
    });

  it("shows only the change screen until a new password is chosen", async () => {
    seed.db.mustChangePassword.push(seed.users.accountant);
    stored();
    renderGate();
    expect(await screen.findByRole("heading", { name: "اختر كلمة مرور جديدة" })).toBeInTheDocument();
    expect(screen.queryByText("الصفحة")).not.toBeInTheDocument();
  });

  it("opens the app once the password is changed", async () => {
    const user = userEvent.setup();
    seed.db.mustChangePassword.push(seed.users.accountant);
    stored();
    renderGate();
    await user.type(await screen.findByLabelText(/كلمة المرور المؤقتة/), "Abcd-Efgh-Jkmn");
    await user.type(screen.getByLabelText(/كلمة المرور الجديدة/), "a brand new passphrase");
    await user.type(screen.getByLabelText(/أعد كتابتها/), "a brand new passphrase");
    await user.click(screen.getByRole("button", { name: "حفظ كلمة المرور" }));
    await waitFor(() => expect(screen.getByText("الصفحة")).toBeInTheDocument());
    expect(seed.db.mustChangePassword).not.toContain(seed.users.accountant);
  });

  it("refuses a mismatch and a short password with a clear message", async () => {
    const user = userEvent.setup();
    seed.db.mustChangePassword.push(seed.users.accountant);
    stored();
    renderGate();
    await user.type(await screen.findByLabelText(/كلمة المرور المؤقتة/), "Abcd-Efgh-Jkmn");
    await user.type(screen.getByLabelText(/كلمة المرور الجديدة/), "short");
    await user.type(screen.getByLabelText(/أعد كتابتها/), "other");
    await user.click(screen.getByRole("button", { name: "حفظ كلمة المرور" }));
    expect(await screen.findByText(/10 أحرف على الأقل/, { selector: "[role=alert], p" })).toBeInTheDocument();
    expect(seed.db.mustChangePassword).toContain(seed.users.accountant);
  });
});

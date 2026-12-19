import { beforeEach, describe, expect, it } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import { createQueryClient } from "@/lib/queryClient";
import { setActorProvider } from "@/services";
import { resetDb } from "@/mocks/db";
import type { Seed } from "@/mocks/seed";
import { useAppContext } from "@/stores/appContext";
import { UiProviders } from "@/test/render";
import Login from "./Login";

let seed: Seed;

beforeEach(() => {
  seed = resetDb("all");
  useAppContext.setState({ currentUserId: null, branch: null, academicYearId: null });
  setActorProvider(() => useAppContext.getState().currentUserId);
});

const show = () =>
  render(
    <QueryClientProvider client={createQueryClient()}>
      <UiProviders>
        <MemoryRouter initialEntries={["/login"]}>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/" element={<p>الرئيسية</p>} />
          </Routes>
        </MemoryRouter>
      </UiProviders>
    </QueryClientProvider>,
  );

describe("login (demo)", () => {
  it("enters as the user the email names, with any password", async () => {
    const user = userEvent.setup();
    show();
    await user.type(screen.getByLabelText(/البريد الإلكتروني/), "accountant@tabshora.example");
    await user.type(screen.getByLabelText(/كلمة المرور/), "whatever");
    await user.click(screen.getByRole("button", { name: "دخول" }));
    expect(await screen.findByText("الرئيسية")).toBeInTheDocument();
    expect(useAppContext.getState().currentUserId).toBe(seed.users.accountant);
  });

  it("an unknown email stays on the page with a clear message", async () => {
    const user = userEvent.setup();
    show();
    await user.type(screen.getByLabelText(/البريد الإلكتروني/), "nobody@tabshora.example");
    await user.type(screen.getByLabelText(/كلمة المرور/), "x");
    await user.click(screen.getByRole("button", { name: "دخول" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("لا يوجد حساب بهذا البريد");
    expect(useAppContext.getState().currentUserId).toBeNull();
  });

  it("a demo account button fills the email, and says any password works", async () => {
    const user = userEvent.setup();
    show();
    expect(screen.getByText(/أي كلمة مرور تفتح الحساب/)).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: /مدير فرع/ }));
    await waitFor(() =>
      expect(screen.getByLabelText(/البريد الإلكتروني/)).toHaveValue("manager.ryd@tabshora.example"),
    );
    expect(screen.getAllByRole("button", { name: /مالك المدرسة|مدير فرع|محاسب|مسؤول مالي/ })).toHaveLength(4);
  });
});

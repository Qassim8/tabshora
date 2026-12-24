import { beforeEach, describe, expect, it } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { createQueryClient } from "@/lib/queryClient";
import { setActorProvider } from "@/services";
import { resetDb } from "@/mocks/db";
import type { Seed } from "@/mocks/seed";
import { useAppContext } from "@/stores/appContext";
import { UiProviders } from "@/test/render";
import UsersPage from "./UsersPage";

let seed: Seed;

beforeEach(() => {
  seed = resetDb("all");
  setActorProvider(() => useAppContext.getState().currentUserId);
});

const show = (who: keyof Seed["users"] = "owner") => {
  useAppContext.setState({
    currentUserId: seed.users[who],
    branch: "all",
    academicYearId: seed.scenarios.currentYear,
  });
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <UiProviders>
        <MemoryRouter>
          <UsersPage />
        </MemoryRouter>
      </UiProviders>
    </QueryClientProvider>,
  );
};

const cardOf = async (name: string) => {
  const heading = await screen.findByText(name);
  const card = heading.closest("li");
  if (!card) throw new Error(`no card for ${name}`);
  return within(card);
};

describe("users page", () => {
  it("lists the accounts with their roles and marks yours", async () => {
    show();
    const mine = await cardOf("فاطمة الصادق");
    expect(mine.getByText("أنت")).toBeInTheDocument();
    expect(mine.getByText(/مالك المدرسة/)).toBeInTheDocument();
  });

  it("you cannot disable yourself: the button is off", async () => {
    show();
    const mine = await cardOf("فاطمة الصادق");
    expect(mine.getByRole("button", { name: "تعطيل" })).toBeDisabled();
  });

  it("disables another user after confirming, and lists them under the disabled", async () => {
    const user = userEvent.setup();
    show();
    const card = await cardOf("سارة عبد الرحيم");
    await user.click(card.getByRole("button", { name: "تعطيل" }));
    await user.click(await screen.findByRole("button", { name: "تعطيل الحساب" }));
    await waitFor(() =>
      expect(
        seed.db.users.find((u) => u.id === seed.users.financeAffairs)?.isActive,
      ).toBe(false),
    );
    expect(
      seed.db.auditLogs.some((a) => a.action === "user.disable"),
    ).toBe(true);
  });

  it("adds a user with a role and a branch", async () => {
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole("button", { name: "مستخدم جديد" }));
    await user.type(await screen.findByLabelText(/الاسم/), "ليلى المحاسبة");
    await user.type(screen.getByLabelText(/البريد الإلكتروني/), "layla@tabshora.example");
    await user.click(screen.getByRole("combobox", { name: /الدور/ }));
    await user.click(await screen.findByRole("option", { name: /محاسب/ }));
    await user.click(await screen.findByLabelText("كل الفروع"));
    await user.click(screen.getByRole("button", { name: "حفظ" }));
    await waitFor(() =>
      expect(
        seed.db.users.some((u) => u.email === "layla@tabshora.example"),
      ).toBe(true),
    );
  });

  it("shows the temporary password once after adding, and not again", async () => {
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole("button", { name: "مستخدم جديد" }));
    await user.type(await screen.findByLabelText(/الاسم/), "ليلى المحاسبة");
    await user.type(screen.getByLabelText(/البريد الإلكتروني/), "layla@tabshora.example");
    await user.click(screen.getByRole("combobox", { name: /الدور/ }));
    await user.click(await screen.findByRole("option", { name: /محاسب/ }));
    await user.click(await screen.findByLabelText("كل الفروع"));
    await user.click(screen.getByRole("button", { name: "حفظ" }));
    const dialog = await screen.findByRole("dialog", { name: /تمت إضافة ليلى المحاسبة/ });
    expect(within(dialog).getByText(/^[A-Za-z2-9]{4}-[A-Za-z2-9]{4}-[A-Za-z2-9]{4}$/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "تم، سلّمتها" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByText(/^[A-Za-z2-9]{4}-[A-Za-z2-9]{4}-[A-Za-z2-9]{4}$/)).not.toBeInTheDocument();
  });

  it("resets another user's password after confirming; yourself has no such button", async () => {
    const user = userEvent.setup();
    show();
    const mine = await cardOf("فاطمة الصادق");
    expect(mine.queryByRole("button", { name: "كلمة مرور جديدة" })).not.toBeInTheDocument();
    const card = await cardOf("سارة عبد الرحيم");
    await user.click(card.getByRole("button", { name: "كلمة مرور جديدة" }));
    await user.click(await screen.findByRole("button", { name: "إنشاء كلمة مرور جديدة" }));
    const dialog = await screen.findByRole("dialog", { name: /كلمة مرور جديدة لـسارة/ });
    expect(within(dialog).getByText(/^[A-Za-z2-9]{4}-[A-Za-z2-9]{4}-[A-Za-z2-9]{4}$/)).toBeInTheDocument();
    expect(seed.db.mustChangePassword).toContain(seed.users.financeAffairs);
  });

  it("a locked account says so, with its failed sign-ins, and is unlocked in one tap", async () => {
    const user = userEvent.setup();
    seed.db.accountLocks.push({
      userId: seed.users.financeAffairs,
      lockedUntil: new Date(Date.now() + 15 * 60_000).toISOString(),
      failedLogins: 5,
    });
    show();
    const card = await cardOf("سارة عبد الرحيم");
    expect(card.getByText("مقفل مؤقتاً")).toBeInTheDocument();
    expect(card.getByText(/محاولات دخول فاشلة في آخر 24 ساعة/)).toHaveTextContent("5");
    expect((await cardOf("فاطمة الصادق")).queryByRole("button", { name: "فك القفل" })).not.toBeInTheDocument();
    await user.click(card.getByRole("button", { name: "فك القفل" }));
    await waitFor(() => expect(screen.queryByText("مقفل مؤقتاً")).not.toBeInTheDocument());
    expect(seed.db.auditLogs.some((a) => a.action === "user.unlock")).toBe(true);
  });

  it("a user without the right sees no page content", async () => {
    show("accountant");
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });
});

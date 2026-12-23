import { beforeEach, describe, expect, it } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import { createQueryClient } from "@/lib/queryClient";
import { setActorProvider } from "@/services";
import { resetDb } from "@/mocks/db";
import type { Seed } from "@/mocks/seed";
import { useAppContext } from "@/stores/appContext";
import { UiProviders } from "@/test/render";
import FinanceSettingsPage from "./FinanceSettingsPage";

let seed: Seed;

beforeEach(() => {
  seed = resetDb("all");
  setActorProvider(() => useAppContext.getState().currentUserId);
});

const show = (path = "/settings/finance") => {
  useAppContext.setState({
    currentUserId: seed.users.owner,
    branch: seed.scenarios.branches.riyadh,
    academicYearId: seed.scenarios.currentYear,
  });
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <UiProviders>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/settings/finance" element={<FinanceSettingsPage />} />
          </Routes>
        </MemoryRouter>
      </UiProviders>
    </QueryClientProvider>,
  );
};

describe("finance settings page", () => {
  it("adds a fee item", async () => {
    const user = userEvent.setup();
    show();
    await user.click(
      await screen.findByRole("button", { name: "نوع رسوم جديد" }),
    );
    await user.type(
      await screen.findByLabelText(/اسم نوع الرسوم/),
      "رسوم المختبر",
    );
    await user.click(screen.getByRole("button", { name: "إضافة نوع الرسوم" }));
    expect(await screen.findByText("رسوم المختبر")).toBeInTheDocument();
    expect(seed.db.feeItems.some((f) => f.name === "رسوم المختبر")).toBe(true);
  });

  it("edits a price in the grid and saves only the changed cell", async () => {
    const user = userEvent.setup();
    const tuition = seed.db.feeItems.find((f) => f.kind === "tuition");
    const entry = seed.db.priceListEntries.find(
      (e) =>
        e.academicYearId === seed.scenarios.currentYear &&
        e.branchId === seed.scenarios.branches.riyadh &&
        e.feeItemId === tuition?.id,
    );
    const grade = seed.db.grades.find((g) => g.id === entry?.gradeId);
    if (!tuition || !entry || !grade) throw new Error("seed: no tuition price");
    const before = seed.db.priceListEntries.length;
    show("/settings/finance?tab=prices");
    const cell = await screen.findByRole("textbox", {
      name: `سعر ${tuition.name} — ${grade.name}`,
    });
    const save = screen.getByRole("button", { name: "حفظ أسعار الصفوف" });
    expect(save).toBeDisabled();
    await user.clear(cell);
    await user.type(cell, "1234");
    await user.click(save);
    await waitFor(() => expect(entry.amountMinor).toBe(123400));
    expect(seed.db.priceListEntries).toHaveLength(before);
    expect(
      screen.getByRole("button", { name: "نسخ من عام سابق" }),
    ).toBeInTheDocument();
  });

  it("changes the withdrawal policy", async () => {
    const user = userEvent.setup();
    show("/settings/finance?tab=policies");
    await user.click(
      await screen.findByRole("radio", { name: /إعفاء غير المدفوع/ }),
    );
    await user.click(screen.getByRole("button", { name: "حفظ السياسات" }));
    await waitFor(() =>
      expect(seed.db.school.financePolicy.withdrawalPolicy).toBe(
        "waive_unpaid",
      ),
    );
  });

  it("shows the last Bankak rate without a field, and keeps what changed meanwhile (DEC-046)", async () => {
    const user = userEvent.setup();
    seed.db.school.financePolicy.lastBankakRate = "600";
    show("/settings/finance?tab=policies");
    const label = await screen.findByText("آخر سعر مستعمل لبنكك");
    expect(label.nextElementSibling).toHaveTextContent("600");
    expect(screen.queryByRole("textbox", { name: /بنكك/ })).toBeNull();
    // While the form is open: a payment writes its rate and the owner, on
    // another device, stops the opening balance.
    seed.db.school.financePolicy = {
      ...seed.db.school.financePolicy,
      lastBankakRate: "612.5",
      allowOpeningBalance: false,
    };
    await user.click(screen.getByRole("radio", { name: /حسب العمر/ }));
    await user.click(screen.getByRole("button", { name: "حفظ السياسات" }));
    await waitFor(() => expect(seed.db.school.financePolicy.siblingOrderBy).toBe("age"));
    expect(seed.db.school.financePolicy).toMatchObject({
      lastBankakRate: "612.5",
      allowOpeningBalance: false,
    });
    expect(await screen.findByText("612.5")).toBeInTheDocument();
  });

  it("switches the sibling order to age, with a one-line explanation", async () => {
    const user = userEvent.setup();
    show("/settings/finance?tab=policies");
    const byEnrollment = await screen.findByRole("radio", {
      name: /حسب ترتيب التسجيل/,
    });
    expect(byEnrollment).toBeChecked();
    expect(
      screen.getByText(/الابن الرابع هو رابع من سُجِّل من أبناء ولي الأمر/),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: /حسب العمر/ }));
    await user.click(screen.getByRole("button", { name: "حفظ السياسات" }));
    await waitFor(() =>
      expect(seed.db.school.financePolicy.siblingOrderBy).toBe("age"),
    );
  });

  it("renaming a ready discount keeps a value changed meanwhile (DEC-046)", async () => {
    const user = userEvent.setup();
    const preset = seed.db.discountPresets.find((p) => p.type === "percent" && p.archivedAt === null);
    if (!preset) throw new Error("seed: no percent preset");
    show("/settings/finance?tab=presets");
    const item = (await screen.findByText(preset.name)).closest("li");
    if (!item) throw new Error("no list item");
    await user.click(within(item).getByRole("button", { name: /تعديل/ }));
    const name = await screen.findByLabelText(/اسم الخصم/);
    preset.value = 33;
    await user.clear(name);
    await user.type(name, "خصم باسم جديد");
    await user.click(screen.getByRole("button", { name: "حفظ الخصم" }));
    await waitFor(() => expect(preset.name).toBe("خصم باسم جديد"));
    expect(preset.value).toBe(33);
  });

  it("lists the ready-made discounts with their suggestion rule", async () => {
    show("/settings/finance?tab=presets");
    const sibling = seed.db.discountPresets.find(
      (p) => p.siblingOrderAtLeast !== null && p.archivedAt === null,
    );
    if (!sibling) throw new Error("seed: no sibling preset");
    const item = (await screen.findByText(sibling.name)).closest("li");
    if (!item) throw new Error("no list item");
    expect(
      within(item).getByText(
        new RegExp(`يُقترح من الابن رقم ${sibling.siblingOrderAtLeast}`),
      ),
    ).toBeInTheDocument();
  });
});

describe("WhatsApp messages", () => {
  it("edits the receipt message with a variable button and shows how it reads", async () => {
    const user = userEvent.setup();
    show("/settings/finance?tab=messages");
    const field = await screen.findByRole("textbox", { name: "رسالة الإيصال" });
    const preview = screen.getByTestId("preview-receipt");
    expect(preview).toHaveTextContent("مرحباً أ. عبدالله محمد الشهري");
    await user.clear(field);
    await user.type(field, "شكراً ");
    await user.click(
      within(screen.getByLabelText("متغيرات رسالة الإيصال")).getByRole("button", {
        name: "{الاسم}",
      }),
    );
    await user.type(field, " على دفع المبلغ في الموعد");
    expect(preview).toHaveTextContent("شكراً عبدالله محمد الشهري على دفع المبلغ في الموعد");
    await user.click(screen.getByRole("button", { name: "حفظ الرسائل" }));
    await waitFor(() =>
      expect(seed.db.school.messageTemplates.receipt).toBe(
        "شكراً {الاسم} على دفع المبلغ في الموعد",
      ),
    );
  });

  it("saves only the message that changed", async () => {
    const user = userEvent.setup();
    show("/settings/finance?tab=messages");
    const field = await screen.findByRole("textbox", { name: "رسالة الإيصال" });
    seed.db.school.messageTemplates = {
      ...seed.db.school.messageTemplates,
      reminder: "نص كتبه غيري أثناء فتح النموذج",
    };
    await user.clear(field);
    await user.type(field, "شكراً على دفع الرسوم");
    await user.click(screen.getByRole("button", { name: "حفظ الرسائل" }));
    await waitFor(() =>
      expect(seed.db.school.messageTemplates.receipt).toBe("شكراً على دفع الرسوم"),
    );
    expect(seed.db.school.messageTemplates.reminder).toBe("نص كتبه غيري أثناء فتح النموذج");
  });

  it("previews the messages without the direction marks, numbers still left to right", async () => {
    show("/settings/finance?tab=messages");
    await screen.findByRole("textbox", { name: "رسالة الإيصال" });
    for (const name of ["receipt", "reminder", "dueSoon"]) {
      const preview = screen.getByTestId(`preview-${name}`);
      expect(preview.textContent).not.toMatch(/[\u200e\u200f\u061c\u2066-\u2069]/);
      expect(preview.querySelector('bdi[dir="ltr"]')).not.toBeNull();
    }
    expect(screen.getByTestId("preview-receipt")).toHaveTextContent(
      "رقم الإيصال: RCPT-RYD-2627-000123",
    );
    // The editor holds the template as written.
    for (const box of screen.getAllByRole<HTMLTextAreaElement>("textbox", { name: /^رسالة/ }))
      expect(box.value).not.toMatch(/[\u200f\u2066\u2069]/);
  });
});

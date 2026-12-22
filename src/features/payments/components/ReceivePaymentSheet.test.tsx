import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import { createQueryClient } from "@/lib/queryClient";
import { services, setActorProvider } from "@/services";
import { AppError } from "@/shared/errors";
import { resetDb } from "@/mocks/db";
import type { Seed } from "@/mocks/seed";
import { useAppContext } from "@/stores/appContext";
import { UiProviders } from "@/test/render";
import FamilyPage from "@/features/families/pages/FamilyPage";
import { ReceivePaymentSheet } from "./ReceivePaymentSheet";

// The PDF is a picture of the page: jsdom cannot draw, so it is stubbed.
vi.mock("../lib/receiptOutput", async (orig) => ({
  ...(await orig<typeof import("../lib/receiptOutput")>()),
  receiptPdf: vi.fn(
    async () => new File(["%PDF-1.4"], "r.pdf", { type: "application/pdf" }),
  ),
}));

let seed: Seed;
beforeEach(() => {
  seed = resetDb("all");
  setActorProvider(() => useAppContext.getState().currentUserId);
});

const show = (familyId: string, who: keyof Seed["users"] = "financeAffairs") => {
  useAppContext.setState({
    currentUserId: seed.users[who],
    branch: seed.scenarios.branches.riyadh,
    academicYearId: seed.scenarios.currentYear,
  });
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <UiProviders>
        <MemoryRouter initialEntries={[`/families/${familyId}`]}>
          <Routes>
            <Route path="/families/:familyId" element={<FamilyPage />} />
          </Routes>
        </MemoryRouter>
      </UiProviders>
    </QueryClientProvider>,
  );
};

const openSheet = async () => {
  const user = userEvent.setup();
  show(seed.scenarios.families.threeKids);
  // Re-queried: the button is re-created once it becomes enabled.
  const enabled = () => {
    const b = screen.getByRole("button", { name: "استلام دفعة" });
    expect(b).toBeEnabled();
    return b;
  };
  await waitFor(enabled, { timeout: 4000 });
  await user.click(enabled());
  const dialog = await screen.findByRole("dialog", { name: /^استلام دفعة من/ });
  await within(dialog).findByRole(
    "button",
    { name: "استلام وإصدار الإيصال" },
    { timeout: 4000 },
  );
  return { user, dialog };
};

describe("<ReceivePaymentSheet>", () => {
  it("takes cash in a few taps and shows the receipt with print and WhatsApp", async () => {
    const { user, dialog } = await openSheet();
    const before = seed.db.payments.length;
    // One-tap suggestion fills the amount; the line under says what is left.
    await user.click(within(dialog).getByRole("button", { name: /^كامل المتبقي/ }));
    expect(within(dialog).getByText(/المتبقي بعد هذه الدفعة/)).toBeInTheDocument();
    await user.clear(within(dialog).getByRole("textbox", { name: /المبلغ المستلم/ }));
    await user.type(within(dialog).getByRole("textbox", { name: /المبلغ المستلم/ }), "1000");
    expect(within(dialog).getByRole("radio", { name: "نقداً" })).toHaveAttribute("aria-checked", "true");
    await user.click(within(dialog).getByRole("button", { name: "استلام وإصدار الإيصال" }));

    const done = await screen.findByRole(
      "dialog",
      { name: "تم استلام الدفعة" },
      { timeout: 4000 },
    );
    expect(seed.db.payments.length).toBe(before + 1);
    const saved = seed.db.payments.at(-1);
    expect(saved?.status).toBe("approved");
    expect(saved?.receipt?.amountMinor).toBe(100000);
    expect(within(done).getByRole("article", { name: /^إيصال رقم/ })).toBeInTheDocument();
    expect(within(done).getByRole("button", { name: "طباعة" })).toBeInTheDocument();
    await waitFor(() =>
      expect(within(done).getByRole("button", { name: "مشاركة الإيصال PDF" })).toBeEnabled(),
    );
    // The payer's own chat with the text ready: never the contact picker.
    const chat = within(done).getByRole("link", { name: "إرسال عبر واتساب" });
    const phone = saved?.receipt?.payer.phone ?? "";
    expect(chat.getAttribute("href")).toMatch(
      new RegExp(`^https://wa\\.me/${phone.slice(1)}\\?text=.`),
    );
    expect(chat).toHaveAttribute("target", "_blank");
    expect(chat).toHaveAttribute("data-variant", "primary");
    expect(within(done).getByRole("button", { name: "تم" })).toHaveAttribute("data-variant", "outline");
    expect(within(done).getByRole("button", { name: "تم" })).toBeInTheDocument();
  });

  it("checks mixed lines against the amount and shows the difference live", async () => {
    const { user, dialog } = await openSheet();
    await user.type(within(dialog).getByRole("textbox", { name: /المبلغ المستلم/ }), "1000");
    await user.click(within(dialog).getByRole("radio", { name: "مختلط" }));
    const amounts = within(dialog).getAllByRole("textbox", { name: /^المبلغ$/ });
    await user.type(amounts[0]!, "600");
    await user.type(amounts[1]!, "300");
    expect(within(dialog).getByText(/الفرق/)).toHaveTextContent("ناقص");
    const before = seed.db.payments.length;
    await user.click(within(dialog).getByRole("button", { name: "استلام وإصدار الإيصال" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("ينقص");
    expect(seed.db.payments.length).toBe(before);
    await user.clear(amounts[1]!);
    await user.type(amounts[1]!, "400");
    expect(within(dialog).getByText("المجموع يساوي المبلغ")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "استلام وإصدار الإيصال" }));
    await screen.findByRole("dialog", { name: "تم استلام الدفعة" }, { timeout: 4000 });
    expect(seed.db.payments.at(-1)?.status).toBe("approved");
    expect(seed.db.paymentLines.filter((l) => l.paymentId === seed.db.payments.at(-1)?.id)).toHaveLength(2);
  });

  it("refuses more than is left and hides the date change without the right", async () => {
    const { user, dialog } = await openSheet();
    expect(within(dialog).queryByRole("button", { name: "تغيير التاريخ" })).not.toBeInTheDocument();
    await user.type(within(dialog).getByRole("textbox", { name: /المبلغ المستلم/ }), "99999999");
    expect(within(dialog).getAllByText(/أكبر من المتبقي/).length).toBeGreaterThan(0);
    const before = seed.db.payments.length;
    await user.click(within(dialog).getByRole("button", { name: "استلام وإصدار الإيصال" }));
    await waitFor(() =>
      expect(within(dialog).getByRole("textbox", { name: /المبلغ المستلم/ })).toHaveAttribute("aria-invalid", "true"),
    );
    expect(seed.db.payments.length).toBe(before);
  });

  it("takes Bankak in pounds: the equivalent follows the rate, then the receipt says all three", async () => {
    const { user, dialog } = await openSheet();
    await user.click(within(dialog).getByRole("radio", { name: /تحويل بنكك/ }));
    await user.type(within(dialog).getByRole("textbox", { name: /المبلغ المحوَّل بالجنيه/ }), "150000");
    await user.type(within(dialog).getByRole("textbox", { name: /^السعر/ }), "600");
    await user.type(within(dialog).getByRole("textbox", { name: /رقم عملية بنكك/ }), "BK-5001");
    // 150,000 pounds at 600 = 250.00, in the amount field (editable).
    await waitFor(() =>
      expect(within(dialog).getByRole("textbox", { name: /المعادل المستلم/ })).toHaveValue("250.00"),
    );
    expect(within(dialog).getByText(/المعادل المحسوب/)).toBeInTheDocument();
    const before = seed.db.payments.length;
    await user.click(within(dialog).getByRole("button", { name: "استلام وإصدار الإيصال" }));
    const done = await screen.findByRole("dialog", { name: "تم استلام الدفعة" }, { timeout: 4000 });
    expect(seed.db.payments.length).toBe(before + 1);
    const saved = seed.db.payments.at(-1);
    expect(saved?.receipt?.amountMinor).toBe(25000);
    expect(within(done).getAllByText(/تحويل بنكك: .*600/).length).toBeGreaterThan(0);
    expect(seed.db.school.financePolicy.lastBankakRate).toBe("600");
  });

  it("asks for the operation number and says when it was already used", async () => {
    const { user, dialog } = await openSheet();
    await user.click(within(dialog).getByRole("radio", { name: /تحويل بنكك/ }));
    await user.type(within(dialog).getByRole("textbox", { name: /المبلغ المحوَّل بالجنيه/ }), "60000");
    await user.type(within(dialog).getByRole("textbox", { name: /^السعر/ }), "600");
    const before = seed.db.payments.length;
    await user.click(within(dialog).getByRole("button", { name: "استلام وإصدار الإيصال" }));
    await waitFor(() =>
      expect(within(dialog).getByRole("textbox", { name: /رقم عملية بنكك/ })).toHaveAttribute("aria-invalid", "true"),
    );
    expect(seed.db.payments.length).toBe(before);
  });

  it("right after registration: starts at the first instalment, offers «لاحقاً», and skips a family that owes nothing", async () => {
    useAppContext.setState({
      currentUserId: seed.users.financeAffairs,
      branch: seed.scenarios.branches.riyadh,
      academicYearId: seed.scenarios.currentYear,
    });
    const onOpenChange = vi.fn();
    const view = (familyId: string) => (
      <QueryClientProvider client={createQueryClient()}>
        <UiProviders>
          <MemoryRouter>
            <ReceivePaymentSheet
              familyAccountId={familyId}
              afterRegistration
              firstOfFamily
              onOpenChange={onOpenChange}
            />
          </MemoryRouter>
        </UiProviders>
      </QueryClientProvider>
    );
    const owes = render(view(seed.scenarios.families.threeKids));
    const dialog = await screen.findByRole("dialog", { name: /^استلام الدفعة الأولى من/ });
    const amount = await within(dialog).findByRole("textbox", { name: /المبلغ المستلم/ }, { timeout: 4000 });
    await waitFor(() => expect(amount).not.toHaveValue(""));
    expect(within(dialog).getByRole("button", { name: "لاحقاً" })).toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalled();
    owes.unmount();

    render(view(seed.scenarios.families.paid));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false), { timeout: 4000 });
  });

  it("right after registration: «لاحقاً» goes on even when the payment data cannot load", async () => {
    const user = userEvent.setup();
    const failing = vi
      .spyOn(services.finance, "getPaymentDraft")
      .mockRejectedValue(new AppError("network", "تعذّر الاتصال"));
    useAppContext.setState({
      currentUserId: seed.users.financeAffairs,
      branch: seed.scenarios.branches.riyadh,
      academicYearId: seed.scenarios.currentYear,
    });
    const onOpenChange = vi.fn();
    render(
      <QueryClientProvider client={createQueryClient()}>
        <UiProviders>
          <MemoryRouter>
            <ReceivePaymentSheet
              familyAccountId={seed.scenarios.families.threeKids}
              afterRegistration
              onOpenChange={onOpenChange}
            />
          </MemoryRouter>
        </UiProviders>
      </QueryClientProvider>,
    );
    await user.click(await screen.findByRole("button", { name: "لاحقاً" }, { timeout: 15000 }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    failing.mockRestore();
  }, 30000);
});

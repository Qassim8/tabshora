import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import { toast } from "sonner";
import { createQueryClient } from "@/lib/queryClient";
import { setActorProvider } from "@/services";
import { resetDb } from "@/mocks/db";
import type { Seed } from "@/mocks/seed";
import { useAppContext } from "@/stores/appContext";
import { UiProviders } from "@/test/render";
import { formatMoney, money } from "@/shared/money";
import { openChargesOf } from "@/mocks/ops/family";
import FamilyPage from "@/features/families/pages/FamilyPage";
import PaymentsPage from "../pages/PaymentsPage";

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

const show = (path: string, who: keyof Seed["users"] = "accountant") => {
  useAppContext.setState({
    currentUserId: seed.users[who],
    branch: seed.scenarios.branches.riyadh,
    academicYearId: seed.scenarios.currentYear,
  });
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <UiProviders>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/families/:familyId" element={<FamilyPage />} />
            <Route path="/payments" element={<PaymentsPage />} />
          </Routes>
        </MemoryRouter>
      </UiProviders>
    </QueryClientProvider>,
  );
};

const latestReceipt = (familyId: string) => {
  const p = seed.db.payments
    .filter((x) => x.familyAccountId === familyId && x.status === "approved")
    .sort((a, b) => b.receivedOn.localeCompare(a.receivedOn))[0];
  if (!p?.number) throw new Error("seed: no approved receipt");
  return p;
};
const left = (familyId: string, currency: string) =>
  openChargesOf(seed.db, familyId, currency).reduce(
    (s, c) => s + Math.max(0, c.balanceMinor),
    0,
  );

describe("past receipts", () => {
  it("opens a receipt, and cancelling says what will be left, keeps the number and marks it «ملغى»", async () => {
    const user = userEvent.setup();
    const familyId = seed.scenarios.families.threeKids;
    const p = latestReceipt(familyId);
    show(`/families/${familyId}`);
    await user.click(
      await screen.findByRole("button", { name: `عرض الإيصال ${p.number ?? ""}` }, { timeout: 4000 }),
    );
    const sheet = await screen.findByRole("dialog", { name: `إيصال رقم ${p.number ?? ""}` });
    expect(within(sheet).getByRole("article", { name: `إيصال رقم ${p.number ?? ""}` })).toBeInTheDocument();
    // Refund is never offered under refundPolicy = none.
    expect(within(sheet).queryByRole("button", { name: "استرداد" })).not.toBeInTheDocument();
    expect(within(sheet).getByRole("link", { name: "إرسال عبر واتساب" })).toBeInTheDocument();

    const amount = seed.db.paymentLines
      .filter((l) => l.paymentId === p.id)
      .reduce((s, l) => s + l.amountMinor, 0);
    const expected = left(familyId, p.currency) + amount;
    await user.click(within(sheet).getByRole("button", { name: "إلغاء الإيصال" }));
    const confirm = await screen.findByRole("alertdialog");
    expect(confirm.textContent?.replace(/[\u200e\u200f\u00a0]/g, " ")).toContain(
      formatMoney(money(expected, p.currency)).replace(/[\u200e\u200f\u00a0]/g, " "),
    );
    await user.type(within(confirm).getByRole("textbox"), "إيصال مكرر بالخطأ");
    await user.click(within(confirm).getByRole("button", { name: "إلغاء الإيصال" }));
    await waitFor(() =>
      expect(seed.db.payments.find((x) => x.id === p.id)?.status).toBe("cancelled"),
    );
    expect(seed.db.payments.find((x) => x.id === p.id)?.number).toBe(p.number);
    expect(left(familyId, p.currency)).toBe(expected);
    expect(await within(sheet).findByText(/هذا الإيصال ملغى/)).toBeInTheDocument();
    // Its message says the money was received: not sent for a cancelled one (DEC-044).
    expect(within(sheet).queryByRole("link", { name: /واتساب/ })).not.toBeInTheDocument();
    expect(within(sheet).getByRole("button", { name: /مشاركة الإيصال PDF|جاري التجهيز/ })).toBeInTheDocument();
  });

  it("offers «استرداد» under the manual policy, only to whom may refund", async () => {
    seed.db.school.financePolicy.refundPolicy = "manual";
    const user = userEvent.setup();
    const familyId = seed.scenarios.families.threeKids;
    const p = latestReceipt(familyId);
    show(`/families/${familyId}`);
    await user.click(
      await screen.findByRole("button", { name: `عرض الإيصال ${p.number ?? ""}` }, { timeout: 4000 }),
    );
    const sheet = await screen.findByRole("dialog", { name: `إيصال رقم ${p.number ?? ""}` });
    await user.click(within(sheet).getByRole("button", { name: "استرداد" }));
    const refund = await screen.findByRole("dialog", { name: /^استرداد من الإيصال/ });
    const amount = within(refund).getByRole("textbox", { name: /المبلغ المسترد/ });
    await user.clear(amount);
    await user.type(amount, "100");
    await user.type(within(refund).getByRole("textbox", { name: /السبب/ }), "انسحاب أحد الأبناء");
    await user.click(within(refund).getByRole("button", { name: "تسجيل الاسترداد" }));
    await waitFor(() =>
      expect(seed.db.paymentRefunds.some((r) => r.paymentId === p.id && r.amountMinor === 10000)).toBe(true),
    );
  });

  it("hides «استرداد» from المسؤول المالي even under the manual policy", async () => {
    seed.db.school.financePolicy.refundPolicy = "manual";
    const user = userEvent.setup();
    const familyId = seed.scenarios.families.threeKids;
    const p = latestReceipt(familyId);
    show(`/families/${familyId}`, "financeAffairs");
    await user.click(
      await screen.findByRole("button", { name: `عرض الإيصال ${p.number ?? ""}` }, { timeout: 4000 }),
    );
    const sheet = await screen.findByRole("dialog", { name: `إيصال رقم ${p.number ?? ""}` });
    await within(sheet).findByRole("article");
    expect(within(sheet).queryByRole("button", { name: "استرداد" })).not.toBeInTheDocument();
  });
});

describe("sending a receipt", () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, "canShare");
    Reflect.deleteProperty(navigator, "share");
    vi.restoreAllMocks();
  });

  const openReceipt = async () => {
    const user = userEvent.setup();
    const familyId = seed.scenarios.families.threeKids;
    const p = latestReceipt(familyId);
    show(`/families/${familyId}`);
    await user.click(
      await screen.findByRole("button", { name: `عرض الإيصال ${p.number ?? ""}` }, { timeout: 4000 }),
    );
    const sheet = await screen.findByRole("dialog", { name: `إيصال رقم ${p.number ?? ""}` });
    const family = seed.db.familyAccounts.find((f) => f.id === familyId);
    const payer = seed.db.guardians.find((g) => g.id === family?.guardianId);
    if (!payer) throw new Error("seed: no payer");
    return { user, sheet, payer };
  };
  const pdfButton = async (sheet: HTMLElement) => {
    const b = await within(sheet).findByRole("button", { name: "مشاركة الإيصال PDF" });
    await waitFor(() => expect(b).toBeEnabled());
    return b;
  };

  it("«إرسال عبر واتساب» is a link to the payer's own chat with the text", async () => {
    const { sheet, payer } = await openReceipt();
    const chat = await within(sheet).findByRole("link", { name: "إرسال عبر واتساب" });
    const url = new URL(chat.getAttribute("href") ?? "");
    expect(url.origin).toBe("https://wa.me");
    expect(url.pathname).toBe(`/${payer.phone.slice(1)}`);
    expect(url.searchParams.get("text")).toContain("تم استلام");
  });

  it("without an international number there is no chat link (never the contact picker), the PDF stays", async () => {
    const familyId = seed.scenarios.families.threeKids;
    const family = seed.db.familyAccounts.find((f) => f.id === familyId);
    const payer = seed.db.guardians.find((g) => g.id === family?.guardianId);
    if (!payer) throw new Error("seed: no payer");
    payer.phone = "0500000000";
    const { sheet } = await openReceipt();
    await pdfButton(sheet);
    expect(within(sheet).queryByRole("link", { name: "إرسال عبر واتساب" })).not.toBeInTheDocument();
  });

  it("«مشاركة الإيصال PDF» hands the file and the text to the share sheet", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { canShare: () => true, share });
    const { user, sheet } = await openReceipt();
    await user.click(await pdfButton(sheet));
    expect(share).toHaveBeenCalledOnce();
    const data = share.mock.calls[0]?.[0] as ShareData;
    expect(data.files?.[0]?.type).toBe("application/pdf");
    expect(data.text).toContain("تم استلام");
  });

  it("where files cannot be shared it downloads the PDF and says so", async () => {
    URL.createObjectURL = vi.fn(() => "blob:x");
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const said = vi.spyOn(toast, "success");
    const { user, sheet } = await openReceipt();
    await user.click(await pdfButton(sheet));
    expect(click).toHaveBeenCalledOnce();
    expect(open).not.toHaveBeenCalled();
    expect(said).toHaveBeenCalledWith(
      "أُنزل ملف الإيصال",
      expect.objectContaining({ description: expect.stringContaining("أرفقه") }),
    );
  });
});

describe("/payments", () => {
  it("lists receipts with the period total, and filters the cancelled ones", async () => {
    const user = userEvent.setup();
    show("/payments?from=any&to=any");
    const table = await screen.findByRole("table", { name: "الإيصالات" }, { timeout: 4000 });
    expect(within(table).getAllByRole("row").length).toBeGreaterThan(2);
    expect(screen.getByRole("region", { name: "مجموع الفترة" })).toHaveTextContent("عدد الإيصالات");
    await user.click(screen.getByRole("button", { name: /تصفية أكثر/ }));
    await user.click(screen.getByRole("button", { name: "ملغى" }));
    await waitFor(() =>
      expect(within(screen.getByRole("table", { name: "الإيصالات" })).queryAllByText("مدفوع")).toHaveLength(0),
    );
    const cancelled = seed.db.payments.find((x) => x.id === seed.scenarios.cancelledPayment);
    // Table and phone cards both carry it.
    expect((await screen.findAllByText(cancelled?.number ?? "-")).length).toBeGreaterThan(0);
  });
});

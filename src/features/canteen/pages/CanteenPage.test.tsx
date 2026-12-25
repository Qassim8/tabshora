import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { createQueryClient } from "@/lib/queryClient";
import { services, setActorProvider } from "@/services";
import { resetDb } from "@/mocks/db";
import type { Seed } from "@/mocks/seed";
import { addDays, formatDateAr } from "@/shared/dates";
import { useAppContext } from "@/stores/appContext";
import { UiProviders } from "@/test/render";
import CanteenPage from "./CanteenPage";

let seed: Seed;
let today: string;

const act = (userId: string, branch = seed.scenarios.branches.riyadh) =>
  useAppContext.setState({
    currentUserId: userId,
    branch,
    academicYearId: seed.scenarios.currentYear,
  });
const newKey = () => crypto.randomUUID();
const take = (date: string, paperMinor = 10000, coinsMinor = 550) =>
  services.canteen.createRevenue(
    { branchId: seed.scenarios.branches.riyadh, date, paperMinor, coinsMinor },
    newKey(),
  );

/** Only the date is fixed; the timers run. */
const itIs = (date: string) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${date}T09:00:00Z`));
};

beforeEach(async () => {
  itIs("2026-12-24"); // a Thursday
  seed = resetDb("all");
  setActorProvider(() => useAppContext.getState().currentUserId);
  act(seed.users.accountant);
  ({ today } = await services.canteen.week({
    branchId: seed.scenarios.branches.riyadh,
  }));
});
afterEach(() => {
  vi.useRealTimers();
});

const show = (query = "") =>
  render(
    <QueryClientProvider client={createQueryClient()}>
      <UiProviders>
        <MemoryRouter initialEntries={[`/canteen${query}`]}>
          <CanteenPage />
        </MemoryRouter>
      </UiProviders>
    </QueryClientProvider>,
  );
/** The button once it may be pressed (a disabled one is another element). */
const ready = (name: string) =>
  waitFor(() => {
    const b = screen.getByRole("button", { name });
    expect(b).toBeEnabled();
    return b;
  });
const figures = () => screen.findByRole("region", { name: "أرقام الأسبوع" });

describe("CanteenPage", () => {
  it("records today's revenue in paper and coins, then offers to correct it", async () => {
    const user = userEvent.setup();
    show();
    await user.click(await ready("إدخال إيراد اليوم"));
    const sheet = await screen.findByRole("dialog", {
      name: `إيراد ${formatDateAr(today)}`,
    });
    // Nothing typed: told what to write.
    await user.click(within(sheet).getByRole("button", { name: "حفظ الإيراد" }));
    expect(
      await within(sheet).findByText("اكتب مبلغ الورق أو مبلغ الحديد"),
    ).toBeInTheDocument();
    await user.type(within(sheet).getByLabelText(/^الورق/), "350");
    await user.type(within(sheet).getByLabelText(/^الحديد/), "42.5");
    expect(within(sheet).getByText("مجموع اليوم").parentElement).toHaveTextContent(
      "392.50",
    );
    await user.click(within(sheet).getByRole("button", { name: "حفظ الإيراد" }));
    expect(
      await screen.findByRole("button", { name: "تعديل إيراد اليوم" }),
    ).toBeInTheDocument();
    await waitFor(async () =>
      expect(await figures()).toHaveTextContent("392.50"),
    );
    const [row] = seed.db.canteenRevenues;
    expect(row).toMatchObject({ date: today, paperMinor: 35000, coinsMinor: 4250 });
  });

  it("adds several invoices to the week and cancels one with a reason", async () => {
    const user = userEvent.setup();
    show();
    for (const [amount, what] of [
      ["120", "عصائر"],
      ["80", "بسكويت"],
    ] as const) {
      await user.click(await ready("إضافة فاتورة"));
      const sheet = await screen.findByRole("dialog");
      await user.type(within(sheet).getByLabelText(/^المبلغ/), amount);
      await user.type(within(sheet).getByLabelText(/^ماذا اشتريت؟/), what);
      await user.click(
        within(sheet).getByRole("button", { name: "حفظ الفاتورة" }),
      );
      expect(await screen.findByText(what)).toBeInTheDocument();
      await waitFor(() =>
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
      );
    }
    expect(await figures()).toHaveTextContent("200.00");
    expect(await figures()).toHaveTextContent("عدد الفواتير: 2");
    await user.click(screen.getByRole("button", { name: "إلغاء فاتورة عصائر" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.type(within(dialog).getByRole("textbox"), "سُجّلت مرتين");
    await user.click(
      within(dialog).getByRole("button", { name: "إلغاء الفاتورة" }),
    );
    await waitFor(async () =>
      expect(await figures()).toHaveTextContent("عدد الفواتير: 1"),
    );
    expect(screen.getByText("ملغى")).toBeInTheDocument();
  });

  it("moves between weeks, never past this one, and fills a missed day", async () => {
    const user = userEvent.setup();
    show();
    expect(await screen.findByText(/^هذا الأسبوع/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "الأسبوع التالي" }),
    ).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "الأسبوع السابق" }));
    const missed = await screen.findAllByRole("button", {
      name: /^إدخال إيراد (?!اليوم)/,
    });
    // Every day of a past week may still be entered.
    await waitFor(() => expect(missed).toHaveLength(6));
    await user.click(missed[2]!);
    const sheet = await screen.findByRole("dialog");
    await user.type(within(sheet).getByLabelText(/^الحديد/), "15");
    await user.click(within(sheet).getByRole("button", { name: "حفظ الإيراد" }));
    await waitFor(() => expect(seed.db.canteenRevenues).toHaveLength(1));
    expect(seed.db.canteenRevenues[0]!.date < today).toBe(true);
    // Still on that week, and back with one press.
    await user.click(
      await screen.findByRole("button", { name: "العودة إلى هذا الأسبوع" }),
    );
    expect(await screen.findByText(/^هذا الأسبوع/)).toBeInTheDocument();
  });

  it("opens today's entry from the home page's button", async () => {
    show("?add=revenue");
    expect(
      await screen.findByRole("dialog", { name: `إيراد ${formatDateAr(today)}` }),
    ).toBeInTheDocument();
  });

  it("on a Friday shows the week just ended, with no entry for today and no next week", async () => {
    const user = userEvent.setup();
    itIs("2026-12-25");
    show();
    expect(await screen.findByText(/^هذا الأسبوع/)).toHaveTextContent(
      `${formatDateAr("2026-12-19")} – ${formatDateAr("2026-12-24")}`,
    );
    expect(
      screen.queryByRole("button", { name: /إيراد اليوم$/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "الأسبوع التالي" }),
    ).toBeDisabled();
    expect(
      screen.getByText("اليوم الجمعة إجازة. يمكنك إكمال الأيام السابقة."),
    ).toBeInTheDocument();
    // An invoice is dated in the week shown.
    await user.click(await ready("إضافة فاتورة"));
    const sheet = await screen.findByRole("dialog");
    await user.type(within(sheet).getByLabelText(/^المبلغ/), "50");
    await user.type(within(sheet).getByLabelText(/^ماذا اشتريت؟/), "خبز");
    await user.click(within(sheet).getByRole("button", { name: "حفظ الفاتورة" }));
    await waitFor(() =>
      expect(seed.db.canteenPurchases[0]?.date).toBe("2026-12-24"),
    );
  });

  it("shows the branches by name on «كل الفروع», where a row can be corrected but none added", async () => {
    const user = userEvent.setup();
    await take(today);
    act(seed.users.owner, "all");
    show();
    expect(await screen.findByText(/اختر فرعاً من أعلى الصفحة/)).toBeInTheDocument();
    expect(screen.queryByText(/إجازة/)).not.toBeInTheDocument();
    const list = await screen.findByRole("list", { name: "إيراد أيام الأسبوع" });
    const branch = seed.db.branches.find(
      (b) => b.id === seed.scenarios.branches.riyadh,
    )!;
    await waitFor(() => expect(list).toHaveTextContent(branch.name));
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "إضافة فاتورة" })).toBeDisabled();
    await user.click(
      screen.getByRole("button", { name: `تعديل إيراد ${formatDateAr(today)}` }),
    );
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("is refused to who has no share in it", async () => {
    act(seed.users.financeAffairs);
    show(`?week=${addDays(today, -7)}`);
    expect((await screen.findAllByText(/صلاحية/)).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("the report (DEC-050)", () => {
  const buy = (date: string, amountMinor: number, description: string) =>
    services.canteen.createPurchase(
      {
        branchId: seed.scenarios.branches.riyadh,
        date,
        amountMinor,
        description,
      },
      newKey(),
    );
  const period = () => screen.findByRole("region", { name: "أرقام الفترة" });

  it("is a second view of the page, this month at first", async () => {
    const user = userEvent.setup();
    await take(today);
    await buy(today, 3000, "عصائر");
    show();
    await user.click(await screen.findByRole("tab", { name: "التقرير" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "تقرير المقصف" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "الشهر" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const cards = await period();
    for (const [label, amount] of [
      ["الورق", "100.00"],
      ["الحديد", "5.50"],
      ["إجمالي الإيراد", "105.50"],
      ["المشتريات", "30.00"],
      ["صافي الربح", "75.50"],
    ] as const) {
      expect(within(cards).getByText(label)).toBeInTheDocument();
      expect(cards).toHaveTextContent(amount);
    }
    expect(screen.getByText("عصائر")).toBeInTheDocument();
  });

  it("reads a year month by month, and opens a month then a day from its row", async () => {
    const user = userEvent.setup();
    await take(today);
    await take(addDays(today, -30), 20000, 0);
    show("?tab=report&p=year");
    expect(await screen.findByText("سنة 2026")).toBeInTheDocument();
    expect(await period()).toHaveTextContent("305.50");
    // The invoices belong to the days, not to a whole year.
    expect(
      screen.queryByRole("heading", { name: "فواتير المشتريات" }),
    ).not.toBeInTheDocument();
    await user.click(await screen.findByRole("link", { name: /ديسمبر/ }));
    expect(screen.getByRole("button", { name: "الشهر" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await user.click(
      await screen.findByRole("link", { name: formatDateAr(today) }),
    );
    expect(screen.getByRole("button", { name: "اليوم" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await waitFor(async () => expect(await period()).toHaveTextContent("105.50"));
  });

  it("moves back a quarter and returns, never past today", async () => {
    const user = userEvent.setup();
    show("?tab=report&p=quarter");
    expect(await screen.findByText("الربع الرابع 2026")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "الفترة التالية" }),
    ).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "الفترة السابقة" }));
    expect(await screen.findByText("الربع الثالث 2026")).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "العودة إلى الفترة الحالية" }),
    );
    expect(await screen.findByText("الربع الرابع 2026")).toBeInTheDocument();
  });
});

import { beforeEach, describe, expect, it } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { createQueryClient } from "@/lib/queryClient";
import { services, setActorProvider } from "@/services";
import { resetDb } from "@/mocks/db";
import { SEED_TODAY, type Seed } from "@/mocks/seed";
import { addDays } from "@/shared/dates";
import { useAppContext } from "@/stores/appContext";
import { UiProviders } from "@/test/render";
import AccountingPage from "./AccountingPage";

let seed: Seed;

const act = (userId: string) =>
  useAppContext.setState({
    currentUserId: userId,
    branch: seed.scenarios.branches.riyadh,
    academicYearId: seed.scenarios.currentYear,
  });

beforeEach(() => {
  seed = resetDb("all");
  setActorProvider(() => useAppContext.getState().currentUserId);
  act(seed.users.owner);
});

const show = (query = "") =>
  render(
    <QueryClientProvider client={createQueryClient()}>
      <UiProviders>
        <MemoryRouter initialEntries={[`/accounting${query}`]}>
          <AccountingPage />
        </MemoryRouter>
      </UiProviders>
    </QueryClientProvider>,
  );

/** The year up to the seed's today. */
const ALL = `p=custom&from=${addDays(SEED_TODAY, -300)}&to=${SEED_TODAY}`;
const journalTable = () => screen.findByRole("table", { name: "القيود اليومية" });

describe("AccountingPage", () => {
  it("opens on the overview, with the three views to choose from", async () => {
    show();
    await screen.findByRole("tab", { name: "المصروفات" });
    expect(
      screen.getAllByRole("tab").map((t) => [t.textContent, t.ariaSelected]),
    ).toEqual([
      ["نظرة عامة", "true"],
      ["المصروفات", "false"],
      ["القيود اليومية", "false"],
    ]);
    expect(
      await screen.findByRole("heading", { name: "المحصّل من الرسوم" }),
    ).toBeInTheDocument();
    for (const name of [
      "أين المال الآن",
      "ما على أولياء الأمور",
      "المحصّل والمصروف شهرياً",
      "المصروفات حسب التصنيف",
    ])
      expect(screen.getByRole("heading", { name })).toBeInTheDocument();
  });

  it("filters the journal by type, «تحصيل الرسوم» among them", async () => {
    const user = userEvent.setup();
    show(`?tab=journal&${ALL}`);
    await journalTable();
    await user.click(screen.getByRole("combobox", { name: "نوع القيد" }));
    expect(
      (await screen.findAllByRole("option")).map((o) => o.textContent),
    ).toEqual([
      "كل الأنواع",
      "تحصيل الرسوم",
      "إلغاء إيصال",
      "استرداد رسوم",
      "مصروف",
      "إلغاء مصروف",
      "أخرى",
    ]);
    await user.click(screen.getByRole("option", { name: "تحصيل الرسوم" }));
    await waitFor(async () => {
      const rows = within(await journalTable()).getAllByRole("row").slice(1);
      expect(rows.length).toBeGreaterThan(0);
      for (const r of rows) {
        expect(r).toHaveTextContent("تحصيل الرسوم");
        expect(r).toHaveTextContent("رسوم الطلاب");
      }
    });
  });

  it("opens an entry with its two sides and its receipt", async () => {
    const user = userEvent.setup();
    show(`?tab=journal&type=fee_collection&${ALL}`);
    const table = await journalTable();
    const [first] = within(table).getAllByRole("button", { name: /^JE-/ });
    await user.click(first!);
    const sheet = await screen.findByRole("dialog");
    const sides = within(sheet).getByRole("table", { name: "طرفا القيد" });
    expect(within(sides).getAllByRole("rowheader")[1]).toHaveTextContent(
      "رسوم الطلاب",
    );
    await user.click(within(sheet).getByRole("button", { name: "عرض الإيصال" }));
    expect(
      await screen.findByRole("dialog", { name: /إيصال/ }),
    ).toBeInTheDocument();
  });

  it("adds, lists and cancels an expense", async () => {
    const user = userEvent.setup();
    const branchId = seed.scenarios.branches.riyadh;
    const { today } = await services.cash.accountingOverview({
      branchId,
      from: SEED_TODAY,
      to: SEED_TODAY,
    });
    await services.cash.createExpense(
      {
        branchId,
        categoryId: seed.db.expenseCategories[0]!.id,
        amountMinor: 700,
        description: "مصروف للاختبار",
        date: today,
      },
      crypto.randomUUID(),
    );
    show(`?tab=expenses&q=${encodeURIComponent("للاختبار")}`);
    const table = await screen.findByRole("table", { name: "المصروفات" });
    const row = (await within(table).findByText("مصروف للاختبار")).closest("tr")!;
    expect(screen.getByRole("region", { name: "مجموع المصروفات" })).toHaveTextContent("العدد: 1");
    await user.click(within(row).getByRole("button"));
    await user.click(await screen.findByRole("menuitem", { name: "إلغاء المصروف" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.type(within(dialog).getByRole("textbox"), "سُجّل خطأً");
    await user.click(within(dialog).getByRole("button", { name: "إلغاء المصروف" }));
    await waitFor(() => expect(row).toHaveTextContent("ملغى"));
    await user.click(screen.getByRole("button", { name: "إضافة مصروف" }));
    expect(await screen.findByRole("dialog", { name: "إضافة مصروف" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await user.click(await screen.findByRole("button", { name: "تصنيفات المصروفات" }));
    expect(await screen.findByRole("dialog", { name: "تصنيفات المصروفات" })).toBeInTheDocument();
  });

  it("keeps the period between views, not the filters", async () => {
    const user = userEvent.setup();
    show(`?tab=journal&type=expense&p=year`);
    await user.click(await screen.findByRole("tab", { name: "المصروفات" }));
    expect(screen.getByRole("button", { name: "هذا العام" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("tab", { name: "القيود اليومية" }));
    expect(screen.getByRole("combobox", { name: "نوع القيد" })).toHaveTextContent("كل الأنواع");
  });

  it("whoever only records expenses sees them alone, as «المصروفات» (DEC-050)", async () => {
    act(seed.users.financeAffairs);
    // The address of the journal is no way in.
    show("?tab=journal");
    expect(
      await screen.findByRole("heading", { level: 1, name: "المصروفات" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    expect(
      await screen.findByRole("button", { name: "إضافة مصروف" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("table", { name: "القيود اليومية" }),
    ).not.toBeInTheDocument();
  });
});

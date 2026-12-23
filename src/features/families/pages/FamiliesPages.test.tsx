import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import { createQueryClient } from "@/lib/queryClient";
import { services, setActorProvider } from "@/services";
import { network } from "@/shared/errors";
import { resetDb } from "@/mocks/db";
import type { Seed } from "@/mocks/seed";
import { useAppContext } from "@/stores/appContext";
import { UiProviders } from "@/test/render";
import FamiliesListPage from "./FamiliesListPage";
import FamilyPage from "./FamilyPage";

let seed: Seed;

beforeEach(() => {
  seed = resetDb("all");
  setActorProvider(() => useAppContext.getState().currentUserId);
});

const show = (path: string, who: keyof Seed["users"] = "accountant") => {
  useAppContext.setState({
    currentUserId: seed.users[who],
    branch: "all",
    academicYearId: seed.scenarios.currentYear,
  });
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <UiProviders>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/families" element={<FamiliesListPage />} />
            <Route path="/families/:familyId" element={<FamilyPage />} />
          </Routes>
        </MemoryRouter>
      </UiProviders>
    </QueryClientProvider>,
  );
};

const threeKids = () => {
  const f = seed.db.familyAccounts.find(
    (x) => x.id === seed.scenarios.families.threeKids,
  );
  if (!f) throw new Error("seed: no threeKids family");
  return f;
};
const guardianOf = (id: string) => {
  const g = seed.db.guardians.find((x) => x.id === id);
  if (!g) throw new Error("seed: no guardian");
  return g;
};

describe("families pages", () => {
  it("lists the families and filters the overdue ones", async () => {
    const user = userEvent.setup();
    show("/families");
    const table = await screen.findByRole("table", { name: "تحصيل الرسوم" });
    expect(within(table).getAllByRole("row").length).toBeGreaterThan(5);
    // Each status button says how many it has.
    const overdue = await screen.findByRole("button", {
      name: /^عليهم متأخرات\s*\d+$/,
    });
    await user.click(overdue);
    expect(overdue).toHaveAttribute("aria-pressed", "true");
    const badges = await screen.findAllByText("متأخر");
    expect(badges.length).toBeGreaterThan(0);
    expect(screen.queryByText("مسدد")).not.toBeInTheDocument();
  });

  it("a retry of the open discount form sends the same key; a new opening sends another (02-api §6)", async () => {
    const user = userEvent.setup();
    // The answer to the first try is lost on the way back.
    const add = vi.spyOn(services.finance, "addDiscount").mockRejectedValueOnce(network());
    try {
      show(`/families/${threeKids().id}`);
      const submit = async (retry: boolean) => {
        if (!retry) {
          const open = () => screen.getByRole("button", { name: "إضافة خصم" });
          await waitFor(() => expect(open()).toBeEnabled());
          await user.click(open());
        }
        const sheet = await screen.findByRole("dialog");
        if (!retry) {
          await user.type(within(sheet).getByRole("textbox", { name: /مبلغ/ }), "10");
          await user.type(within(sheet).getByRole("textbox", { name: /السبب/ }), "خصم استثنائي");
        }
        await user.click(within(sheet).getByRole("button", { name: "إضافة الخصم" }));
      };
      await submit(false);
      await screen.findByText(network().message);
      await submit(true);
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      await submit(false);
      await waitFor(() => expect(add).toHaveBeenCalledTimes(3));
      const keys = add.mock.calls.map((x) => x[1]);
      expect(keys[1]).toBe(keys[0]);
      expect(keys[2]).not.toBe(keys[0]);
    } finally {
      add.mockRestore();
    }
  });

  it("shows the payer's figures, children, payment dates and one «استلام دفعة» button", async () => {
    const family = threeKids();
    const payer = guardianOf(family.guardianId);
    show(`/families/${family.id}`);
    expect(
      await screen.findByRole("heading", { name: payer.fullName, level: 1 }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "تحصيل الرسوم" })).toHaveAttribute(
      "href",
      "/families",
    );
    const figures = screen.getByRole("region", { name: /^المبالغ/ });
    expect(
      within(figures).getByText(`المتبقي على ${payer.fullName}`),
    ).toBeInTheDocument();
    expect(within(figures).getByText("المتأخر")).toBeInTheDocument();
    expect(screen.getAllByRole("article")).toHaveLength(3);
    expect(
      screen.getByRole("heading", { name: "مواعيد الدفع" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /واتساب/ })).toHaveAttribute(
      "href",
      expect.stringMatching(/^https:\/\/wa\.me\/\d+$/),
    );
    expect(
      screen.queryByRole("button", { name: /تسجيل دفعة/ }),
    ).not.toBeInTheDocument();
    // One big button; on «كل الفروع» it waits for a branch.
    const receive = await screen.findByRole(
      "button",
      { name: "استلام دفعة" },
      { timeout: 4000 },
    );
    expect(receive).toBeDisabled();
    // «إضافة خصم» is in the fees section itself, not folded (DEC-032).
    const fees = screen.getByRole("region", { name: "الرسوم والخصومات" });
    const details = screen.getByRole("button", { name: /تفاصيل أكثر/ });
    expect(details).toHaveAttribute("aria-expanded", "false");
    expect(
      within(fees).getByRole("button", { name: "إضافة خصم" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("discount-not-granted"),
    ).not.toBeInTheDocument();
  });

  it("edits a payment date in place and saves the schedule", async () => {
    const user = userEvent.setup();
    const family = threeKids();
    const schedule = () =>
      seed.db.paymentSchedules.find(
        (p) =>
          p.familyAccountId === family.id &&
          p.academicYearId === seed.scenarios.currentYear,
      );
    const before = schedule();
    if (!before || before.lines.length < 2)
      throw new Error("seed: threeKids has no schedule");
    show(`/families/${family.id}`);
    const last = before.lines.at(-1);
    const edit = await screen.findByRole("button", {
      name: `تعديل ${last?.label ?? ""}`,
    });
    await waitFor(() => expect(edit).toBeEnabled());
    await user.click(edit);
    const editor = screen.getByRole("group", {
      name: `تعديل ${last?.label ?? ""}`,
    });
    const date = within(editor).getByLabelText("التاريخ");
    await user.clear(date);
    await user.type(date, "2027-06-15");
    await user.click(within(editor).getByRole("button", { name: "حفظ" }));
    await waitFor(() =>
      expect(schedule()?.lines.map((l) => l.dueDate)).toContain("2027-06-15"),
    );
  });

  it("«تغيير التقسيط» previews the new dates and saves them", async () => {
    const user = userEvent.setup();
    const family = threeKids();
    show(`/families/${family.id}`);
    const open = await screen.findByRole("button", { name: "تغيير التقسيط" });
    await waitFor(() => expect(open).toBeEnabled());
    await user.click(open);
    const dialog = await screen.findByRole("dialog", { name: "تغيير التقسيط" });
    await user.selectOptions(
      within(dialog).getByLabelText("قسّم المتبقي على"),
      "3",
    );
    await user.selectOptions(within(dialog).getByLabelText("كل"), "2");
    const start = within(dialog).getByLabelText("ابتداءً من");
    await user.clear(start);
    await user.type(start, "2027-02-01");
    const preview = within(dialog).getByRole("region", {
      name: "المواعيد الجديدة",
    });
    // The three new dates appear as you choose, before saving.
    expect(preview.textContent).toMatch(/فبراير/);
    expect(preview.textContent).toMatch(/أبريل/);
    expect(preview.textContent).toMatch(/يونيو/);
    await user.click(
      within(dialog).getByRole("button", { name: "حفظ المواعيد" }),
    );
    await waitFor(() => {
      const lines =
        seed.db.paymentSchedules.find(
          (p) =>
            p.familyAccountId === family.id &&
            p.academicYearId === seed.scenarios.currentYear,
        )?.lines ?? [];
      expect(lines.map((l) => l.dueDate)).toEqual(
        expect.arrayContaining(["2027-02-01", "2027-04-01", "2027-06-01"]),
      );
    });
  });

  it("offers to send an approved receipt, never a cancelled one", async () => {
    const payments = seed.db.payments.filter(
      (p) => p.familyAccountId === seed.scenarios.families.threeKids && p.status === "approved" && p.number,
    );
    const [cancelled] = payments;
    if (!cancelled) throw new Error("seed: no receipt");
    cancelled.status = "cancelled";
    show(`/families/${cancelled.familyAccountId}`);
    await screen.findByRole("button", { name: `طباعة الإيصال ${cancelled.number}` });
    expect(screen.queryByRole("button", { name: `إرسال الإيصال ${cancelled.number}` })).not.toBeInTheDocument();
    if (payments[1])
      expect(screen.getByRole("button", { name: `إرسال الإيصال ${payments[1].number}` })).toBeInTheDocument();
  });

  it("cancels a discount with a reason; it leaves the table and stays in the log", async () => {
    const user = userEvent.setup();
    const family = seed.scenarios.families.threeKids;
    const discounts = () => screen.queryAllByRole("button", { name: /^إلغاء خصم إخوة على/ });
    show(`/families/${family}`);
    await waitFor(() => expect(discounts().length).toBeGreaterThan(0));
    const before = discounts().length;
    await user.click(discounts()[0] as HTMLElement);
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("ولا يُقترح من جديد تلقائياً");
    const confirm = within(dialog).getByRole("button", { name: "إلغاء الخصم" });
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByRole("textbox", { name: /سبب الإلغاء/ }), "مُنح خطأً");
    await user.click(confirm);
    await waitFor(() => expect(discounts()).toHaveLength(before - 1));
    const reversal = seed.db.chargeAdjustments.at(-1);
    expect(reversal).toMatchObject({ kind: "sibling", reason: "مُنح خطأً" });
    expect(reversal?.reversesAdjustmentId).toBeTruthy();
    // The same suggestion does not come back on the page.
    expect(screen.queryByRole("button", { name: /^تطبيق/ })).not.toBeInTheDocument();
  });

  it("the fees of a former payer offer no discount and no cancelling", async () => {
    const family = seed.db.familyAccounts.find((f) => f.id === seed.scenarios.families.threeKids);
    const link = seed.db.studentGuardians.find((l) => l.guardianId === family?.guardianId && l.isPayer);
    if (!link) throw new Error("seed: no child");
    const child = seed.db.students.find((s) => s.id === link.studentId);
    // Someone else pays for the child now; their old charges stay here.
    link.isPayer = false;
    show(`/families/${family?.id}`);
    const table = await screen.findByRole("table", { name: `رسوم ${child?.fullName}` });
    expect(within(table).getAllByText("قبل تغيير ولي الأمر الدافع").length).toBeGreaterThan(0);
    expect(within(table).queryAllByRole("button")).toEqual([]);
  });

  it("hides discount actions from a user outside discountGrantRoles", async () => {
    seed.db.school.financePolicy.discountGrantRoles = ["owner"];
    show(`/families/${seed.scenarios.families.threeKids}`);
    await screen.findByRole("heading", { name: "الرسوم والخصومات" });
    expect(
      screen.queryByRole("button", { name: "إضافة خصم" }),
    ).not.toBeInTheDocument();
    // Said in words, so the user knows who to ask (not just a missing button).
    expect(screen.getByTestId("discount-not-granted")).toHaveTextContent(
      "الخصم يمنحه المالك أو المحاسب",
    );
    expect(
      screen.queryByRole("button", { name: /^خصم على|^إلغاء خصم/ }),
    ).not.toBeInTheDocument();
  });

  it("applies the price list to students without fees, after a preview", async () => {
    const user = userEvent.setup();
    const charged = (id: string) =>
      seed.db.charges.some(
        (c) =>
          c.studentId === id &&
          c.academicYearId === seed.scenarios.currentYear &&
          c.lifecycle === "active",
      );
    show("/families");
    // The button is replaced once the context loads: query it afresh.
    const opener = () =>
      screen.getByRole("button", { name: "تطبيق أسعار الصفوف" });
    await waitFor(() => expect(opener()).toBeEnabled(), { timeout: 5000 });
    await user.click(opener());
    const apply = await screen.findByRole("button", {
      name: /^تطبيق على المحددين: [1-9]/,
    });
    const ready = screen.getByRole("region", { name: "جاهزون للتطبيق" });
    const boxes = within(ready)
      .getAllByRole("checkbox")
      .filter((b) => b.id !== "apply-all");
    const ids = boxes.map((b) => b.id.replace("apply-", ""));
    expect(ids.some(charged)).toBe(false);
    await user.click(apply);
    await user.click(await screen.findByRole("button", { name: "تطبيق" }));
    await waitFor(() => expect(ids.every(charged)).toBe(true), {
      timeout: 5000,
    });
  });
  it("age order: alerts a younger child after an elder enrolls; «تجاهل» is remembered", async () => {
    const user = userEvent.setup();
    const db = seed.db;
    const familyId = seed.scenarios.families.threeKids;
    const family = db.familyAccounts.find((f) => f.id === familyId);
    const kids = db.studentGuardians
      .filter((l) => l.guardianId === family?.guardianId && l.isPayer)
      .map((l) => l.studentId);
    // The first-enrolled child has no sibling discount; make it the eldest…
    const first = kids.find(
      (k) =>
        !db.chargeAdjustments.some(
          (a) =>
            a.presetId !== null &&
            db.charges.some((c) => c.id === a.chargeId && c.studentId === k),
        ),
    );
    const st = db.students.find((s) => s.id === first);
    const enr = db.enrollments.find(
      (e) => e.studentId === first && e.status === "active",
    );
    const link = db.studentGuardians.find(
      (l) => l.studentId === first && l.isPayer,
    );
    if (!st || !enr || !link) throw new Error("seed: no first child");
    st.birthDate = "2009-01-01";
    // …then enroll an even older one under the age order.
    db.school.financePolicy.siblingOrderBy = "age";
    const elder = crypto.randomUUID();
    db.students.push({
      ...st,
      id: elder,
      studentNumber: "S-99999",
      birthDate: "2008-01-01",
    });
    db.enrollments.push({ ...enr, id: crypto.randomUUID(), studentId: elder });
    db.studentGuardians.push({
      ...link,
      id: crypto.randomUUID(),
      studentId: elder,
    });

    const view = show(`/families/${familyId}`);
    const alerts = await screen.findByRole("list", {
      name: "تنبيهات خصم الإخوة",
    });
    expect(
      within(alerts).getByText(new RegExp(`^يستحق ${st.fullName} `)),
    ).toBeInTheDocument();
    expect(
      within(alerts).getByText(/الابن الثاني بين إخوته \(حسب العمر\)/),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        within(alerts).getByRole("button", { name: /^تجاهل/ }),
      ).toBeEnabled(),
    );
    await user.click(within(alerts).getByRole("button", { name: /^تجاهل/ }));
    await waitFor(() =>
      expect(
        screen.queryByRole("list", { name: "تنبيهات خصم الإخوة" }),
      ).not.toBeInTheDocument(),
    );
    expect(db.discountSuggestionDismissals).toHaveLength(1);

    view.unmount();
    show(`/families/${familyId}`);
    expect(
      await screen.findByRole("heading", { name: "الرسوم والخصومات" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("list", { name: "تنبيهات خصم الإخوة" }),
    ).not.toBeInTheDocument();
  });
});

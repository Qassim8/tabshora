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

  it("shows the payer's figures, children, payment dates and one «استلام دفعة» button", async () => {
    const user = userEvent.setup();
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
    // Discounts are folded under «تفاصيل أكثر».
    expect(
      screen.queryByRole("button", { name: "إضافة خصم" }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /تفاصيل أكثر/ }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "إضافة خصم" })).toBeEnabled(),
    );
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

  it("hides discount actions from a user outside discountGrantRoles", async () => {
    const user = userEvent.setup();
    seed.db.school.financePolicy.discountGrantRoles = ["owner"];
    show(`/families/${seed.scenarios.families.threeKids}`);
    await user.click(
      await screen.findByRole("button", { name: /تفاصيل أكثر/ }),
    );
    await screen.findByRole("heading", { name: "الخصومات والرسوم" });
    expect(
      screen.queryByRole("button", { name: "إضافة خصم" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^خصم على/ }),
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
    await user.click(
      await screen.findByRole("button", { name: /تفاصيل أكثر/ }),
    );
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
    await user.click(
      await screen.findByRole("button", { name: /تفاصيل أكثر/ }),
    );
    expect(
      await screen.findByRole("heading", { name: "الخصومات والرسوم" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("list", { name: "تنبيهات خصم الإخوة" }),
    ).not.toBeInTheDocument();
  });
});

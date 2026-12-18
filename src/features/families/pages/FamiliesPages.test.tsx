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

  it("shows a family's figures, schedule and children, without a payment button", async () => {
    show(`/families/${seed.scenarios.families.threeKids}`);
    expect(await screen.findByText("جدول الدفعات")).toBeInTheDocument();
    const figures = screen.getByRole("region", { name: /^أرقام الأسرة/ });
    expect(within(figures).getByText("المتبقي")).toBeInTheDocument();
    expect(within(figures).getByText("المتأخر")).toBeInTheDocument();
    expect(screen.getAllByRole("article")).toHaveLength(3);
    expect(
      screen.queryByRole("button", { name: /تسجيل دفعة/ }),
    ).not.toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "إضافة خصم" })).toBeEnabled(),
    );
  });

  it("hides discount actions from a user outside discountGrantRoles", async () => {
    seed.db.school.financePolicy.discountGrantRoles = ["owner"];
    show(`/families/${seed.scenarios.families.threeKids}`);
    await screen.findByText("جدول الدفعات");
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
    const alerts = await screen.findByRole("list", {
      name: "تنبيهات خصم الإخوة",
    });
    expect(
      within(alerts).getByText(
        new RegExp(`الأسرة مؤهلة لخصم .* على ${st.fullName}`),
      ),
    ).toBeInTheDocument();
    expect(
      within(alerts).getByText(/الابن الثاني في الأسرة \(حسب العمر\)/),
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
    expect(await screen.findByText("جدول الدفعات")).toBeInTheDocument();
    expect(
      screen.queryByRole("list", { name: "تنبيهات خصم الإخوة" }),
    ).not.toBeInTheDocument();
  });
});

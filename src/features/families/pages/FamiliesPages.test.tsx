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
    const table = await screen.findByRole("table", { name: "حسابات الأسر" });
    expect(within(table).getAllByRole("row").length).toBeGreaterThan(5);
    await user.click(screen.getByRole("combobox", { name: "حالة الأسرة" }));
    await user.click(await screen.findByRole("option", { name: "متأخرة" }));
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
      screen.getByRole("button", { name: "تطبيق قائمة الأسعار" });
    await waitFor(() => expect(opener()).toBeEnabled());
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
    await waitFor(() => expect(ids.every(charged)).toBe(true));
  });
});

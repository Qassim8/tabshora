import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { createQueryClient } from "@/lib/queryClient";
import { setActorProvider } from "@/services";
import { resetDb } from "@/mocks/db";
import type { Seed } from "@/mocks/seed";
import { useAppContext } from "@/stores/appContext";
import { UiProviders } from "@/test/render";
import StudentsListPage from "./StudentsListPage";

let seed: Seed;

beforeEach(() => {
  seed = resetDb("all");
  setActorProvider(() => useAppContext.getState().currentUserId);
});

const renderAs = (who: keyof Seed["users"]) => {
  useAppContext.setState({
    currentUserId: seed.users[who],
    branch: null,
    academicYearId: seed.scenarios.currentYear,
  });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <UiProviders>
        <MemoryRouter>
          <StudentsListPage />
        </MemoryRouter>
      </UiProviders>
    </QueryClientProvider>,
  );
  return userEvent.setup();
};

describe("«أولياء الأمور» tab of the students page (DEC-042)", () => {
  it("shows guardians with children, remaining, overdue and last payment; two filters", async () => {
    const user = renderAs("owner");
    await user.click(await screen.findByRole("tab", { name: "أولياء الأمور" }));
    const table = await screen.findByRole("table", { name: "أولياء الأمور" });
    for (const h of ["ولي الأمر", "الأبناء", "المتبقي", "المتأخر", "آخر دفعة"])
      expect(
        within(table).getByRole("columnheader", { name: h }),
      ).toBeInTheDocument();
    const group = screen.getByRole("group", { name: "عرض أولياء الأمور" });
    expect(within(group).getAllByRole("button")).toHaveLength(2);
    expect(
      within(group).getByRole("button", { name: /عليه مستحقات/ }),
    ).toHaveAttribute("aria-pressed", "true");
    // Each filter shows how many it holds; «الكل» holds at least as many.
    const count = (name: RegExp) =>
      Number(
        within(within(group).getByRole("button", { name })).getByText(/^\d+$/)
          .textContent,
      );
    await vi.waitFor(() =>
      expect(count(/الكل/)).toBeGreaterThanOrEqual(count(/عليه مستحقات/)),
    );
    expect(count(/عليه مستحقات/)).toBeGreaterThan(0);
    await user.click(within(group).getByRole("button", { name: /الكل/ }));
    expect(
      within(group).getByRole("button", { name: /الكل/ }),
    ).toHaveAttribute("aria-pressed", "true");
  }, 30000);

  it("a user without fees access gets no tab", async () => {
    renderAs("teacher");
    await screen.findByRole("table", undefined, { timeout: 4000 }).catch(() => null);
    expect(screen.queryByRole("tab", { name: "أولياء الأمور" })).toBeNull();
  }, 30000);
});

import { beforeEach, describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router";
import { createQueryClient } from "@/lib/queryClient";
import { setActorProvider } from "@/services";
import { resetDb } from "@/mocks/db";
import type { Seed } from "@/mocks/seed";
import { useAppContext } from "@/stores/appContext";
import { UiProviders } from "@/test/render";
import StudentProfilePage from "./StudentProfilePage";

let seed: Seed;

beforeEach(() => {
  seed = resetDb("all");
  setActorProvider(() => useAppContext.getState().currentUserId);
  useAppContext.setState({
    currentUserId: seed.users.financeAffairs,
    branch: seed.scenarios.branches.riyadh,
    academicYearId: seed.scenarios.currentYear,
  });
});

function renderProfile(path: string) {
  const router = createMemoryRouter(
    [{ path: "/students/:studentId", element: <StudentProfilePage /> }],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider client={createQueryClient()}>
      <UiProviders>
        <RouterProvider router={router} />
      </UiProviders>
    </QueryClientProvider>,
  );
}

/** A child of the three-children payer, with their family account. */
function childOfThreeKids() {
  const family = seed.db.familyAccounts.find(
    (f) => f.id === seed.scenarios.families.threeKids,
  );
  const guardian = seed.db.guardians.find((g) => g.id === family?.guardianId);
  const link = seed.db.studentGuardians.find(
    (l) => l.guardianId === guardian?.id && l.isPayer,
  );
  if (!family || !guardian || !link) throw new Error("no family");
  return { family, guardian, studentId: link.studentId };
}

describe("student profile (DEC-028)", () => {
  it("puts the payer's card on top, with what is owed and a link to their page", async () => {
    const { family, guardian, studentId } = childOfThreeKids();
    renderProfile(`/students/${studentId}`);
    const card = await screen.findByRole("region", {
      name: `ولي الأمر الدافع: ${guardian.fullName}`,
    });
    expect(
      await within(card).findByText(`المتبقي على ${guardian.fullName}`),
    ).toBeInTheDocument();
    expect(within(card).getByText("المتأخر")).toBeInTheDocument();
    expect(
      within(card).getByRole("link", {
        name: `فتح صفحة ${guardian.fullName}`,
      }),
    ).toHaveAttribute("href", `/families/${family.id}`);
  });

  it("shows the year's attendance to whoever sees it (DEC-052)", async () => {
    const { studentId } = childOfThreeKids();
    useAppContext.setState({ currentUserId: seed.users.owner });
    renderProfile(`/students/${studentId}?tab=attendance`);
    expect(
      await screen.findByRole("region", { name: "أرقام حضور الطالب" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "أيام الغياب والتأخر" }),
    ).toBeInTheDocument();
    // Read only: the days are not buttons, but say what happened.
    expect(
      screen.getAllByRole("gridcell", { name: /حاضر|متأخر|غائب/ }).length,
    ).toBeGreaterThan(0);
  });

  it("has three tabs and no finance tab", async () => {
    const { studentId } = childOfThreeKids();
    renderProfile(`/students/${studentId}`);
    const tabs = await screen.findAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual([
      "نظرة عامة",
      "السجل الدراسي",
      "معلومات إضافية",
    ]);
  });

  it("opens an old ?tab=notes link on «معلومات إضافية»", async () => {
    const { studentId } = childOfThreeKids();
    renderProfile(`/students/${studentId}?tab=notes`);
    expect(
      await screen.findByRole("tab", { name: "معلومات إضافية" }),
    ).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByText("ملاحظات عامة")).toBeInTheDocument();
  });
});

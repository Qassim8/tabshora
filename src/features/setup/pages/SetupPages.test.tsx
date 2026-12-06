import { beforeEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import type { ReactElement } from "react";
import { createQueryClient } from "@/lib/queryClient";
import { setActorProvider } from "@/services";
import { resetDb } from "@/mocks/db";
import type { Seed } from "@/mocks/seed";
import { useAppContext } from "@/stores/appContext";
import { UiProviders } from "@/test/render";
import AcademicYearsPage from "./AcademicYearsPage";
import BranchesPage from "./BranchesPage";
import SectionsPage from "./SectionsPage";
import StructurePage from "./StructurePage";

let seed: Seed;

beforeEach(() => {
  seed = resetDb("all");
  setActorProvider(() => useAppContext.getState().currentUserId);
});

const show = (ui: ReactElement, branch: string = "all") => {
  useAppContext.setState({
    currentUserId: seed.users.owner,
    branch,
    academicYearId: seed.scenarios.currentYear,
  });
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <UiProviders>
        <MemoryRouter>{ui}</MemoryRouter>
      </UiProviders>
    </QueryClientProvider>,
  );
};

describe("setup pages", () => {
  it("sections: lists the sections of the selected branch by grade", async () => {
    show(<SectionsPage />, seed.db.branches[0]?.id);
    // A regression guard: the list request must be within the page-size limit.
    expect((await screen.findAllByText(/^الشعبة /)).length).toBeGreaterThan(0);
    expect(screen.queryByText("تعذّر تحميل البيانات")).not.toBeInTheDocument();
  });

  it("sections: creation needs one branch, so it is disabled on all branches", async () => {
    show(<SectionsPage />);
    await screen.findAllByText(/^الشعبة /);
    expect(screen.getByRole("button", { name: "شعبة جديدة" })).toBeDisabled();
  });

  it("sections: tells the user to build the structure first when there is none", async () => {
    seed.db.sections = [];
    seed.db.grades = [];
    seed.db.stages = [];
    show(<SectionsPage />);
    expect(
      await screen.findByText("أنشئ المراحل والصفوف أولاً"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "فتح المراحل والصفوف" }),
    ).toHaveAttribute("href", "/academic/structure");
  });

  it("structure: offers the Saudi template when empty", async () => {
    seed.db.sections = [];
    seed.db.grades = [];
    seed.db.stages = [];
    show(<StructurePage />);
    expect(
      await screen.findByRole("button", {
        name: /إنشاء الهيكل السعودي المعتاد/,
      }),
    ).toBeInTheDocument();
  });

  it("structure: shows stages with their grades", async () => {
    show(<StructurePage />);
    expect((await screen.findAllByText(/^الشعب:/)).length).toBeGreaterThan(0);
    expect(
      screen.queryByRole("button", { name: /إنشاء الهيكل السعودي/ }),
    ).not.toBeInTheDocument();
  });

  it("years: marks the current year and invites the first one when none", async () => {
    const { unmount } = show(<AcademicYearsPage />);
    expect((await screen.findAllByText("العام الحالي")).length).toBe(1);
    unmount();
    seed.db.academicYears = [];
    seed.db.terms = [];
    show(<AcademicYearsPage />);
    expect(
      await screen.findByText("لا يوجد عام دراسي بعد"),
    ).toBeInTheDocument();
  });

  it("branches: lists the branches with their codes", async () => {
    show(<BranchesPage />);
    const first = seed.db.branches[0];
    expect(await screen.findByText(first?.name ?? "")).toBeInTheDocument();
  });
});

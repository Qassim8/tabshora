import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  configure,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router";
import { createQueryClient } from "@/lib/queryClient";
import { setActorProvider } from "@/services";
import { resetDb } from "@/mocks/db";
import type { Seed } from "@/mocks/seed";
import type { ModuleKey } from "@/shared/modules";
import { genderPlacementProblem } from "@/shared/placement";
import { useAppContext } from "@/stores/appContext";
import { useUnsavedChanges } from "@/stores/unsavedChanges";
import { UiProviders } from "@/test/render";
import StudentProfilePage from "../pages/StudentProfilePage";

vi.setConfig({ testTimeout: 30_000 });
configure({ asyncUtilTimeout: 8000 });

let seed: Seed;

function setup(modules: ModuleKey[] | "all") {
  seed = resetDb(modules);
  setActorProvider(() => useAppContext.getState().currentUserId);
  useUnsavedChanges.setState({ dirty: new Set(), pending: null });
  useAppContext.setState({
    currentUserId: seed.users.owner,
    branch: seed.scenarios.branches.riyadh,
    academicYearId: seed.scenarios.currentYear,
  });
}

beforeEach(() => setup("all"));

function renderProfile(studentId: string) {
  const router = createMemoryRouter(
    [{ path: "/students/:studentId", element: <StudentProfilePage /> }],
    { initialEntries: [`/students/${studentId}`] },
  );
  render(
    <QueryClientProvider client={createQueryClient()}>
      <UiProviders>
        <RouterProvider router={router} />
      </UiProviders>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

type User = ReturnType<typeof userEvent.setup>;

/** Write buttons wait for the year to load (archived years are read only). */
async function clickWhenEnabled(user: User, name: RegExp) {
  // Re-query: the disabled wrapper is replaced once the year is known.
  await waitFor(() =>
    expect(screen.getByRole("button", { name })).toBeEnabled(),
  );
  await user.click(screen.getByRole("button", { name }));
}

async function chooseReason(user: User) {
  await user.click(screen.getByRole("combobox", { name: /سبب الانسحاب/ }));
  await user.click(
    within(await screen.findByRole("listbox")).getByRole("option", {
      name: "انتقال الأسرة إلى مدينة أخرى",
    }),
  );
}

const openEnrollment = (studentId: string) =>
  seed.db.enrollments.find(
    (e) =>
      e.studentId === studentId &&
      e.academicYearId === seed.scenarios.currentYear &&
      e.status === "active",
  );

describe("withdrawal from the profile", () => {
  it("with fees off: no settlement screen, the student is withdrawn", async () => {
    setup(["core"]);
    const id = seed.scenarios.overdueStudent;
    const user = renderProfile(id);
    await clickWhenEnabled(user, /^انسحاب$/);
    await chooseReason(user);
    // Straight to confirmation: the button is the final action.
    await user.click(screen.getByRole("button", { name: "تسجيل الانسحاب" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(
      within(dialog).getByRole("button", { name: "تسجيل الانسحاب" }),
    );
    await waitFor(() =>
      expect(seed.db.students.find((s) => s.id === id)?.status).toBe(
        "withdrawn",
      ),
    );
    expect(
      seed.db.charges.filter(
        (c) => c.studentId === id && c.lifecycle === "cancelled",
      ),
    ).toHaveLength(0);
    expect(await screen.findByText("الطالب منسحب")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /إعادة قيد/ })).toBeEnabled();
  });

  it("with fees on, keep_full: shows the child's share and keeps the debt", async () => {
    seed.db.school.financePolicy.withdrawalPolicy = "keep_full";
    const id = seed.scenarios.overdueStudent;
    const enr = openEnrollment(id);
    const adjustments = seed.db.chargeAdjustments.length;
    const user = renderProfile(id);
    await clickWhenEnabled(user, /^انسحاب$/);
    await chooseReason(user);
    await user.click(
      screen.getByRole("button", { name: "التالي: الحساب النهائي" }),
    );
    expect(
      await screen.findByText("يبقى المتبقي على ولي الأمر الدافع"),
    ).toBeInTheDocument();
    expect(screen.getByText("حصته من المدفوع")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "تسجيل الانسحاب" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(
      within(dialog).getByRole("button", { name: "تسجيل الانسحاب" }),
    );
    await waitFor(() =>
      expect(seed.db.enrollments.find((e) => e.id === enr?.id)?.status).toBe(
        "withdrawn",
      ),
    );
    expect(seed.db.chargeAdjustments).toHaveLength(adjustments);
  });

  it("with fees on, waive_unpaid: adds the withdrawal waiver", async () => {
    seed.db.school.financePolicy.withdrawalPolicy = "waive_unpaid";
    const id = seed.scenarios.overdueStudent;
    const user = renderProfile(id);
    await clickWhenEnabled(user, /^انسحاب$/);
    await chooseReason(user);
    await user.click(
      screen.getByRole("button", { name: "التالي: الحساب النهائي" }),
    );
    expect(await screen.findByText("إعفاء عند الانسحاب")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "تسجيل الانسحاب" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(/إعفاء عند الانسحاب/)).toBeInTheDocument();
    await user.click(
      within(dialog).getByRole("button", { name: "تسجيل الانسحاب" }),
    );
    await waitFor(() =>
      expect(
        seed.db.chargeAdjustments.some(
          (a) =>
            a.kind === "withdrawal_waiver" &&
            seed.db.charges.some(
              (c) => c.id === a.chargeId && c.studentId === id,
            ),
        ),
      ).toBe(true),
    );
  });
});

describe("transfer from the profile", () => {
  it("with fees off: asks for the reason and moves the student", async () => {
    setup(["core"]);
    const id = seed.scenarios.overdueStudent;
    const old = openEnrollment(id);
    const student = seed.db.students.find((s) => s.id === id);
    const branch = seed.db.branches.find((b) => b.id === old?.branchId);
    const target = seed.db.sections.find(
      (s) =>
        s.branchId === old?.branchId &&
        s.academicYearId === seed.scenarios.currentYear &&
        s.id !== old?.sectionId &&
        s.archivedAt === null &&
        student !== undefined &&
        branch !== undefined &&
        genderPlacementProblem(student.gender, s, branch.genderPolicy) === null,
    );
    if (!old || !target) throw new Error("no target");
    const grade = seed.db.grades.find((g) => g.id === target.gradeId);

    const user = renderProfile(id);
    await clickWhenEnabled(user, /^نقل$/);
    await user.click(
      await screen.findByRole("combobox", { name: /الشعبة الجديدة/ }),
    );
    await user.click(
      within(await screen.findByRole("listbox")).getByRole("option", {
        name: new RegExp(`^${grade?.name} - ${target.name}`),
      }),
    );
    await user.click(screen.getByRole("button", { name: "نقل الطالب" }));
    const dialog = await screen.findByRole("alertdialog");
    const confirm = within(dialog).getByRole("button", { name: "نقل الطالب" });
    expect(confirm).toBeDisabled(); // the reason is mandatory
    await user.type(within(dialog).getByLabelText(/سبب النقل/), "توزيع الشعب");
    await user.click(confirm);

    await waitFor(() => expect(openEnrollment(id)?.sectionId).toBe(target.id));
    expect(seed.db.enrollments.find((e) => e.id === old.id)?.status).toBe(
      "transferred",
    );
  });
});

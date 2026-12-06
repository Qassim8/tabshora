import { beforeEach, describe, expect, it } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider, Outlet } from "react-router";
import { createQueryClient } from "@/lib/queryClient";
import { setActorProvider } from "@/services";
import { resetDb } from "@/mocks/db";
import type { Seed } from "@/mocks/seed";
import { UnsavedChangesGuard } from "@/app/guards/UnsavedChangesGuard";
import { useAppContext } from "@/stores/appContext";
import { useUnsavedChanges } from "@/stores/unsavedChanges";
import { UiProviders } from "@/test/render";
import { RegisterStudentSheet } from "./RegisterStudentSheet";

let seed: Seed;

beforeEach(() => {
  seed = resetDb();
  setActorProvider(() => useAppContext.getState().currentUserId);
  useUnsavedChanges.setState({ dirty: new Set(), pending: null });
  useAppContext.setState({
    currentUserId: seed.users.owner,
    branch: seed.scenarios.branches.riyadh,
    academicYearId: seed.scenarios.currentYear,
  });
});

function Host() {
  return (
    <>
      <UnsavedChangesGuard />
      <RegisterStudentSheet open onOpenChange={() => undefined} />
      <Outlet />
    </>
  );
}

function renderSheet() {
  const router = createMemoryRouter(
    [
      {
        path: "/",
        element: <Host />,
        children: [{ path: "students/:id", element: <p>صفحة الملف</p> }],
      },
    ],
    { initialEntries: ["/"] },
  );
  render(
    <QueryClientProvider client={createQueryClient()}>
      <UiProviders>
        <RouterProvider router={router} />
      </UiProviders>
    </QueryClientProvider>,
  );
  return { router, user: userEvent.setup() };
}

/** A Riyadh section a girl can join, with names to pick it in the UI. */
function femaleSection(opts: { full?: boolean } = {}) {
  const db = seed.db;
  const section = db.sections.find(
    (s) =>
      s.branchId === seed.scenarios.branches.riyadh &&
      s.academicYearId === seed.scenarios.currentYear &&
      s.archivedAt === null &&
      s.gender !== "boys" &&
      db.enrollments.some((e) => e.sectionId === s.id && e.status === "active"),
  );
  if (!section) throw new Error("no section");
  if (opts.full) section.capacity = 1;
  const grade = db.grades.find((g) => g.id === section.gradeId);
  const stage = db.stages.find((st) => st.id === grade?.stageId);
  if (!grade || !stage) throw new Error("no grade");
  return { section, grade, stage };
}

type User = ReturnType<typeof userEvent.setup>;

async function pick(user: User, label: RegExp, option: string | RegExp) {
  await user.click(await screen.findByRole("combobox", { name: label }));
  const list = await screen.findByRole("listbox");
  await user.click(within(list).getByRole("option", { name: option }));
}

async function fillStudent(user: User, name: string) {
  const [first = "", father = "", family = ""] = name.split(" ");
  await user.type(await screen.findByLabelText(/الاسم الأول/), first);
  await user.type(screen.getByLabelText(/اسم الأب/), father);
  await user.type(screen.getByLabelText(/اسم العائلة/), family);
  await pick(user, /الجنس/, "أنثى");
  await user.type(screen.getByLabelText(/تاريخ الميلاد/), "2020-03-14");
  await user.click(screen.getByRole("button", { name: "التالي" }));
}

async function addNewGuardian(user: User, name: string, phone: string) {
  await user.click(await screen.findByRole("tab", { name: /ولي أمر جديد/ }));
  await user.type(screen.getByLabelText(/اسم ولي الأمر/), name);
  await user.type(screen.getByLabelText(/^رقم الهاتف/), phone);
  const add = screen.getByRole("button", { name: "إضافة ولي الأمر" });
  await waitFor(() => expect(add).toBeEnabled(), { timeout: 4000 });
  await user.click(add);
}

async function placeIn(user: User, place: ReturnType<typeof femaleSection>) {
  await user.click(await screen.findByRole("button", { name: "التالي" }));
  await pick(user, /المرحلة/, place.stage.name);
  await pick(user, /الصف/, place.grade.name);
  await pick(user, /الشعبة/, new RegExp(`^${place.section.name}`));
}

describe("<RegisterStudentSheet>", () => {
  it("warns that a full section is full but still lets the user go on", async () => {
    const place = femaleSection({ full: true });
    const { user } = renderSheet();
    await fillStudent(user, "ليان محمد الحربي");
    await addNewGuardian(user, "سامي علي الغامدي", "0501112233");
    await placeIn(user, place);

    expect(await screen.findByText("الشعبة ممتلئة")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "التالي" }));
    expect(
      await screen.findByRole("button", { name: "تسجيل الطالب" }),
    ).toBeEnabled();
  }, 30000);

  it("leaves for the profile after saving, with no unsaved-changes prompt", async () => {
    const place = femaleSection();
    const { user, router } = renderSheet();
    await fillStudent(user, "ليان محمد الحربي");
    await addNewGuardian(user, "سامي علي الغامدي", "٠٥٠١١١٢٢٣٣");
    await placeIn(user, place);
    await user.click(screen.getByRole("button", { name: "التالي" }));
    await user.click(
      await screen.findByRole("button", { name: "تسجيل الطالب" }),
    );
    // The fees step follows; skipping it opens the profile.
    await user.click(
      await screen.findByRole(
        "button",
        { name: "تخطي الآن" },
        { timeout: 5000 },
      ),
    );

    await waitFor(
      () => expect(router.state.location.pathname).toMatch(/^\/students\//),
      { timeout: 5000 },
    );
    expect(
      screen.queryByText("تجاهل التعديلات غير المحفوظة؟"),
    ).not.toBeInTheDocument();
    expect(await screen.findByText("صفحة الملف")).toBeInTheDocument();
  }, 30000);

  it("the fees step pre-fills prices and suggests the sibling discount", async () => {
    const place = femaleSection();
    const family = seed.db.familyAccounts.find(
      (f) => f.id === seed.scenarios.families.threeKids,
    );
    const guardian = seed.db.guardians.find((g) => g.id === family?.guardianId);
    if (!guardian) throw new Error("no guardian");
    const { user, router } = renderSheet();
    await fillStudent(user, "ليان راكان البقمي");
    await user.click(await screen.findByRole("tab", { name: /ولي أمر جديد/ }));
    await user.type(screen.getByLabelText(/اسم ولي الأمر/), guardian.fullName);
    await user.type(
      screen.getByLabelText(/^رقم الهاتف/),
      `0${guardian.phone.slice(4)}`,
    );
    await user.click(
      await screen.findByRole(
        "button",
        { name: new RegExp(`ربط ${guardian.fullName}`) },
        { timeout: 4000 },
      ),
    );
    await placeIn(user, place);
    await user.click(screen.getByRole("button", { name: "التالي" }));
    await user.click(
      await screen.findByRole("button", { name: "تسجيل الطالب" }),
    );

    expect(
      await screen.findByText("خصومات مقترحة", undefined, { timeout: 5000 }),
    ).toBeInTheDocument();
    const suggestion = screen.getByRole("checkbox", { name: /خصم الأخ/ });
    expect(suggestion).not.toBeChecked();
    expect(screen.getByLabelText(/^مبلغ الرسوم الدراسية/)).not.toHaveValue("");

    await user.click(suggestion);
    await user.click(screen.getByRole("button", { name: "حفظ الرسوم" }));
    await waitFor(
      () => expect(router.state.location.pathname).toMatch(/^\/students\//),
      { timeout: 5000 },
    );
    const studentId = router.state.location.pathname.split("/")[2];
    const charges = seed.db.charges.filter((c) => c.studentId === studentId);
    expect(charges.length).toBeGreaterThan(0);
    expect(charges.every((c) => c.familyAccountId === family?.id)).toBe(true);
    expect(
      seed.db.chargeAdjustments.some(
        (a) => a.kind === "sibling" && charges.some((c) => c.id === a.chargeId),
      ),
    ).toBe(true);
  }, 40000);

  it("asks before closing with unsaved edits", async () => {
    const { user } = renderSheet();
    await user.type(await screen.findByLabelText(/الاسم الأول/), "ل");
    await user.click(screen.getByRole("button", { name: "إلغاء" }));
    expect(await screen.findByText("تجاهل التعديلات؟")).toBeInTheDocument();
  });

  it("shows the existing guardian when the phone is already registered", async () => {
    const existing = seed.db.guardians.find((g) => g.phone.startsWith("+966"));
    if (!existing) throw new Error("no guardian");
    const local = `0${existing.phone.slice(4)}`;
    const arabic = local.replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)] ?? d);
    const { user } = renderSheet();
    await fillStudent(user, "ليان محمد الحربي");
    await user.click(await screen.findByRole("tab", { name: /ولي أمر جديد/ }));
    await user.type(screen.getByLabelText(/اسم ولي الأمر/), "اسم آخر");
    await user.type(screen.getByLabelText(/^رقم الهاتف/), arabic);

    expect(
      await screen.findByText("يوجد ولي أمر مسجل بهذا الرقم", undefined, {
        timeout: 4000,
      }),
    ).toBeInTheDocument();
    // Adding a duplicate needs the explicit "continue as new" confirmation.
    expect(
      screen.getByRole("button", { name: "إضافة ولي الأمر" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", {
        name: new RegExp(`ربط ${existing.fullName}`),
      }),
    ).toBeInTheDocument();
  }, 30000);

  it("keeps the number as typed in Western digits", async () => {
    const { user } = renderSheet();
    await fillStudent(user, "ليان محمد الحربي");
    await user.click(await screen.findByRole("tab", { name: /ولي أمر جديد/ }));
    const phone = screen.getByLabelText(/^رقم الهاتف/);
    await user.type(phone, "٠٥٠١٢٣٤٥٦٧");
    expect(phone).toHaveValue("0501234567");
    expect(phone).toHaveAttribute("dir", "ltr");
  });
});

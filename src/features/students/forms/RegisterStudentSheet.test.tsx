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

function Host({ payer = null }: { payer?: string | null }) {
  return (
    <>
      <UnsavedChangesGuard />
      <RegisterStudentSheet
        open
        onOpenChange={() => undefined}
        payerGuardianId={payer}
      />
      <Outlet />
    </>
  );
}

function renderSheet(payer: string | null = null) {
  const router = createMemoryRouter(
    [
      {
        path: "/",
        element: <Host payer={payer} />,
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

async function retype(user: User, label: RegExp, text: string) {
  const input = await screen.findByLabelText(label);
  await user.clear(input);
  if (text) await user.type(input, text);
}

/** Step 2: names (replacing what the father's name filled in), gender, birth date. */
async function fillStudent(user: User, name: string) {
  const [first = "", father = "", family = ""] = name.split(" ");
  await retype(user, /الاسم الأول/, first);
  await retype(user, /اسم الأب/, father);
  await retype(user, /اسم الجد/, "");
  await retype(user, /اسم العائلة/, family);
  await user.click(screen.getByRole("radio", { name: "أنثى" }));
  await user.type(screen.getByLabelText(/تاريخ الميلاد/), "2020-03-14");
}

/** Step 1: a phone nobody has, then the new guardian's name. */
async function newGuardian(user: User, name: string, phone: string) {
  await user.type(await screen.findByLabelText("رقم هاتف ولي الأمر"), phone);
  const nameField = await screen.findByLabelText(
    /اسم ولي الأمر الكامل/,
    undefined,
    {
      timeout: 4000,
    },
  );
  await user.type(nameField, name);
  await user.click(screen.getByRole("button", { name: "التالي" }));
}

async function placeIn(user: User, place: ReturnType<typeof femaleSection>) {
  // One list of grades under the stage headings, searchable.
  await pick(user, /^الصف$/, new RegExp(`^${place.grade.name}`));
  await pick(user, /الشعبة/, new RegExp(`^${place.section.name}`));
}

/** The first payment opens after the save; «لاحقاً» goes on to the profile. */
async function putOffFirstPayment(user: User) {
  const sheet = await screen.findByRole(
    "dialog",
    { name: /^استلام (الدفعة الأولى|دفعة) من/ },
    { timeout: 5000 },
  );
  await user.click(
    await within(sheet).findByRole("button", { name: "لاحقاً" }, { timeout: 4000 }),
  );
}

const localPhone = (e164: string) => `0${e164.slice(4)}`;

describe("<RegisterStudentSheet> (3 steps, DEC-028)", () => {
  it("warns that a full section is full but still lets the user go on", async () => {
    const place = femaleSection({ full: true });
    const { user } = renderSheet();
    await newGuardian(user, "سامي علي الغامدي", "0501112233");
    await fillStudent(user, "ليان سامي الغامدي");
    await placeIn(user, place);
    expect(await screen.findByText("الشعبة ممتلئة")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "التالي" }));
    expect(
      await screen.findByRole("button", { name: "حفظ التسجيل" }),
    ).toBeEnabled();
  }, 30000);

  it("fills the child's names from the father's and saves in one go", async () => {
    const place = femaleSection();
    const { user, router } = renderSheet();
    await newGuardian(user, "سامي علي الغامدي", "٠٥٠١١١٢٢٣٣");
    expect(await screen.findByLabelText(/اسم الأب/)).toHaveValue("سامي");
    expect(screen.getByLabelText(/اسم الجد/)).toHaveValue("علي");
    expect(screen.getByLabelText(/اسم العائلة/)).toHaveValue("الغامدي");
    await user.type(screen.getByLabelText(/الاسم الأول/), "ليان");
    await user.click(screen.getByRole("radio", { name: "أنثى" }));
    await user.type(screen.getByLabelText(/تاريخ الميلاد/), "2020-03-14");
    await placeIn(user, place);
    await user.click(screen.getByRole("button", { name: "التالي" }));
    const summary = await screen.findByRole("region", { name: "ملخص التسجيل" });
    expect(summary).toHaveTextContent("ليان سامي علي الغامدي");
    expect(summary).toHaveTextContent("سامي علي الغامدي (جديد)");
    await user.click(screen.getByRole("button", { name: "حفظ التسجيل" }));
    await putOffFirstPayment(user);

    await waitFor(
      () => expect(router.state.location.pathname).toMatch(/^\/students\//),
      { timeout: 5000 },
    );
    expect(
      screen.queryByText("تجاهل التعديلات غير المحفوظة؟"),
    ).not.toBeInTheDocument();
    expect(await screen.findByText("صفحة الملف")).toBeInTheDocument();
    const studentId = router.state.location.pathname.split("/")[2];
    // Fees and payment dates were saved with the student.
    expect(seed.db.charges.some((c) => c.studentId === studentId)).toBe(true);
  }, 30000);

  it("continues with an existing payer found by phone: prices, the sibling discount and the dates", async () => {
    const place = femaleSection();
    const family = seed.db.familyAccounts.find(
      (f) => f.id === seed.scenarios.families.threeKids,
    );
    const guardian = seed.db.guardians.find((g) => g.id === family?.guardianId);
    if (!family || !guardian) throw new Error("no guardian");
    const { user, router } = renderSheet();
    await user.type(
      await screen.findByLabelText("رقم هاتف ولي الأمر"),
      localPhone(guardian.phone),
    );
    await user.click(
      await screen.findByRole(
        "button",
        { name: `متابعة مع ${guardian.fullName}` },
        { timeout: 4000 },
      ),
    );
    await fillStudent(user, "ليان راكان البقمي");
    await placeIn(user, place);
    await user.click(screen.getByRole("button", { name: "التالي" }));

    expect(
      await screen.findByText("خصم مقترح", undefined, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/^مبلغ الرسوم الدراسية/)).not.toHaveValue("");
    expect(
      screen.getByRole("heading", { name: "مواعيد الدفع" }),
    ).toBeInTheDocument();
    // A callout of its own: what it saves, and one plain «تطبيق» (DEC-032).
    const callout = screen.getByRole("region", { name: "خصم مقترح" });
    expect(callout).toHaveTextContent(/يوفّر على/);
    await user.click(within(callout).getByRole("button", { name: "تطبيق" }));
    expect(screen.getByRole("button", { name: /مطبّق، إلغاء/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await user.click(screen.getByRole("button", { name: "حفظ التسجيل" }));
    await putOffFirstPayment(user);
    await waitFor(
      () => expect(router.state.location.pathname).toMatch(/^\/students\//),
      { timeout: 5000 },
    );
    const studentId = router.state.location.pathname.split("/")[2];
    const charges = seed.db.charges.filter((c) => c.studentId === studentId);
    expect(charges.length).toBeGreaterThan(0);
    expect(charges.every((c) => c.familyAccountId === family.id)).toBe(true);
    expect(
      seed.db.chargeAdjustments.some(
        (a) => a.kind === "sibling" && charges.some((c) => c.id === a.chargeId),
      ),
    ).toBe(true);
  }, 40000);

  it("a clerk who may not grant discounts sees the suggestion and who gives it, with no «تطبيق»", async () => {
    useAppContext.setState({ currentUserId: seed.users.financeAffairs });
    seed.db.school.financePolicy.discountGrantRoles = ["owner"];
    const place = femaleSection();
    const family = seed.db.familyAccounts.find(
      (f) => f.id === seed.scenarios.families.threeKids,
    );
    const guardian = seed.db.guardians.find((g) => g.id === family?.guardianId);
    if (!family || !guardian) throw new Error("no guardian");
    const { user } = renderSheet();
    await user.type(
      await screen.findByLabelText("رقم هاتف ولي الأمر"),
      localPhone(guardian.phone),
    );
    await user.click(
      await screen.findByRole(
        "button",
        { name: `متابعة مع ${guardian.fullName}` },
        { timeout: 4000 },
      ),
    );
    await fillStudent(user, "ليان راكان البقمي");
    await placeIn(user, place);
    await user.click(screen.getByRole("button", { name: "التالي" }));
    const callout = await screen.findByRole(
      "region",
      { name: "خصم مقترح" },
      { timeout: 5000 },
    );
    expect(callout).toHaveTextContent("الخصم يمنحه المالك أو المحاسب");
    expect(
      within(callout).queryByRole("button", { name: "تطبيق" }),
    ).not.toBeInTheDocument();
  }, 40000);

  it("continues into the first payment: the first instalment is ready, one tap saves it and shows the receipt, then the profile", async () => {
    const place = femaleSection();
    const { user, router } = renderSheet();
    const clicks = { count: 0 };
    const click = async (el: HTMLElement) => {
      clicks.count += 1;
      await user.click(el);
    };
    await newGuardian(user, "سامي علي الغامدي", "0501112288");
    clicks.count += 1; // «التالي» of the guardian step (inside newGuardian)
    await fillStudent(user, "ليان سامي الغامدي");
    await placeIn(user, place);
    await click(screen.getByRole("button", { name: "التالي" }));
    await screen.findByRole("region", { name: "ملخص التسجيل" });
    await click(screen.getByRole("button", { name: "حفظ التسجيل" }));

    // The payment sheet is in place of the profile: nothing to search for.
    const sheet = await screen.findByRole(
      "dialog",
      { name: /^استلام الدفعة الأولى من سامي علي الغامدي/ },
      { timeout: 5000 },
    );
    expect(router.state.location.pathname).toBe("/");
    const amount = await within(sheet).findByRole(
      "textbox",
      { name: /المبلغ المستلم/ },
      { timeout: 4000 },
    );
    // Suggested: the first instalment, so nothing is typed.
    await waitFor(() => expect(amount).not.toHaveValue(""));
    const students = seed.db.students.length;
    await click(within(sheet).getByRole("button", { name: "استلام وإصدار الإيصال" }));
    const done = await screen.findByRole(
      "dialog",
      { name: "تم استلام الدفعة" },
      { timeout: 5000 },
    );
    expect(seed.db.students.length).toBe(students);
    const payment = seed.db.payments.at(-1);
    expect(payment?.status).toBe("approved");
    expect(payment?.receipt?.children[0]?.fullName).toContain("ليان");
    // The same first instalment, from the payment dates saved with the student.
    const family = seed.db.familyAccounts.at(-1);
    expect(payment?.familyAccountId).toBe(family?.id);
    expect(within(done).getByRole("button", { name: "طباعة" })).toBeInTheDocument();
    expect(
      await within(done).findByRole("button", { name: "إرسال الإيصال بواتساب" }),
    ).toBeInTheDocument();
    await click(within(done).getByRole("button", { name: "تم" }));
    await waitFor(
      () => expect(router.state.location.pathname).toMatch(/^\/students\//),
      { timeout: 5000 },
    );
    // From «تسجيل طالب» (1 click, outside this test) to the receipt in hand:
    // التالي ×2, حفظ, استلام, تم = 5 here; the old way went through the profile and the payer page: 8 (DEC-032).
    expect(clicks.count).toBe(5);
  }, 60000);

  it("searches by name instead, with the same results", async () => {
    const guardian = seed.db.guardians.find(
      (g) => g.id === seed.db.familyAccounts[0]?.guardianId,
    );
    if (!guardian) throw new Error("no guardian");
    const { user } = renderSheet();
    await user.click(
      await screen.findByRole("button", { name: "البحث بالاسم بدلاً من ذلك" }),
    );
    await user.type(screen.getByLabelText("اسم ولي الأمر"), guardian.fullName);
    expect(
      await screen.findByRole(
        "button",
        { name: new RegExp(`^متابعة مع`) },
        { timeout: 4000 },
      ),
    ).toBeInTheDocument();
  }, 30000);

  it("keeps everything typed when the save fails, and leads to the step to fix", async () => {
    const place = femaleSection();
    const { user } = renderSheet();
    await newGuardian(user, "سامي علي الغامدي", "0501112244");
    await fillStudent(user, "ليان سامي الغامدي");
    await placeIn(user, place);
    await user.click(screen.getByRole("button", { name: "التالي" }));
    await screen.findByRole("region", { name: "ملخص التسجيل" });
    // Meanwhile someone else registers a guardian with that number.
    const other = seed.db.guardians[0];
    if (!other) throw new Error("no guardian");
    seed.db.guardians.push({
      ...other,
      id: crypto.randomUUID(),
      phone: "+966501112244",
    });
    const students = seed.db.students.length;
    await user.click(screen.getByRole("button", { name: "حفظ التسجيل" }));
    expect(
      await screen.findByText("لم يُحفظ التسجيل، وكل ما أدخلته باقٍ"),
    ).toBeInTheDocument();
    expect(seed.db.students).toHaveLength(students);
    await user.click(
      screen.getByRole("button", { name: "الانتقال إلى «ولي الأمر»" }),
    );
    expect(await screen.findByLabelText(/اسم ولي الأمر الكامل/)).toHaveValue(
      "سامي علي الغامدي",
    );
    await user.click(screen.getByRole("button", { name: "التالي" }));
    expect(await screen.findByLabelText(/الاسم الأول/)).toHaveValue("ليان");
  }, 40000);

  it("«إضافة ابن» starts at the student with the payer known", async () => {
    const family = seed.db.familyAccounts.find(
      (f) => f.id === seed.scenarios.families.threeKids,
    );
    const guardian = seed.db.guardians.find((g) => g.id === family?.guardianId);
    if (!guardian) throw new Error("no guardian");
    renderSheet(guardian.id);
    expect(await screen.findByLabelText(/الاسم الأول/)).toBeInTheDocument();
    expect(screen.getByRole("listitem", { current: "step" })).toHaveTextContent(
      "الطالب والصف",
    );
  }, 20000);

  it("lists the grades under stage headings and finds one by typing", async () => {
    const place = femaleSection();
    const { user } = renderSheet();
    await newGuardian(user, "سامي علي الغامدي", "0501112266");
    await user.click(await screen.findByRole("combobox", { name: /^الصف$/ }));
    const list = await screen.findByRole("listbox");
    const groups = within(list).getAllByRole("group");
    expect(groups.length).toBeGreaterThan(0);
    await user.keyboard(place.grade.name);
    expect(
      await within(list).findByRole("option", {
        name: new RegExp(place.grade.name),
      }),
    ).toBeInTheDocument();
  }, 30000);

  it("gender is two visible buttons", async () => {
    const { user } = renderSheet();
    await newGuardian(user, "سامي علي الغامدي", "0501112277");
    const girl = await screen.findByRole("radio", { name: "أنثى" });
    expect(girl).toHaveAttribute("aria-checked", "false");
    await user.click(girl);
    expect(girl).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "ذكر" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
  }, 30000);

  it("asks before closing with unsaved edits", async () => {
    const { user } = renderSheet();
    await user.type(
      await screen.findByLabelText("رقم هاتف ولي الأمر"),
      "0501112255",
    );
    await user.type(
      await screen.findByLabelText(/اسم ولي الأمر الكامل/, undefined, {
        timeout: 4000,
      }),
      "س",
    );
    await user.click(screen.getByRole("button", { name: "إلغاء" }));
    expect(await screen.findByText("تجاهل التعديلات؟")).toBeInTheDocument();
  });

  it("keeps the number as typed in Western digits", async () => {
    const { user } = renderSheet();
    const phone = await screen.findByLabelText("رقم هاتف ولي الأمر");
    await user.type(phone, "٠٥٠١٢٣٤٥٦٧");
    expect(phone).toHaveValue("0501234567");
    expect(phone).toHaveAttribute("dir", "ltr");
  });
});

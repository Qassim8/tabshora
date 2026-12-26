import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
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
import { RegisterFamilySheet } from "./RegisterFamilySheet";

let seed: Seed;
let errors: MockInstance<typeof console.error>;

beforeEach(() => {
  errors = vi.spyOn(console, "error");
  seed = resetDb();
  setActorProvider(() => useAppContext.getState().currentUserId);
  useUnsavedChanges.setState({ dirty: new Set(), pending: null });
  useAppContext.setState({
    currentUserId: seed.users.owner,
    branch: seed.scenarios.branches.riyadh,
    academicYearId: seed.scenarios.currentYear,
  });
});

afterEach(() => {
  // A state update during another component's render is a bug, not noise.
  const rendering = errors.mock.calls.filter((c) =>
    String(c[0]).includes("Cannot update a component"),
  );
  errors.mockRestore();
  expect(rendering).toEqual([]);
});

function Host({ payer = null }: { payer?: string | null }) {
  return (
    <>
      <UnsavedChangesGuard />
      <RegisterFamilySheet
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
        children: [
          { path: "students/:id", element: <p>صفحة الملف</p> },
          { path: "families/:id", element: <p>صفحة ولي الأمر</p> },
        ],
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

type User = ReturnType<typeof userEvent.setup>;

/** A Riyadh section a girl can join (with prices), by its list label. */
function girlSection() {
  const db = seed.db;
  const section = db.sections.find(
    (s) =>
      s.branchId === seed.scenarios.branches.riyadh &&
      s.academicYearId === seed.scenarios.currentYear &&
      s.archivedAt === null &&
      s.gender !== "boys" &&
      db.priceListEntries.some((p) => p.gradeId === s.gradeId),
  );
  const grade = db.grades.find((g) => g.id === section?.gradeId);
  if (!section || !grade) throw new Error("no section");
  return { section, grade };
}

const localPhone = (e164: string) => `0${e164.slice(4)}`;

async function fillChild(user: User, index: number, first: string) {
  const card = await screen.findByRole("region", { name: `الابن ${index + 1}` });
  const q = within(card);
  await user.clear(q.getByLabelText(/الاسم الأول/));
  await user.type(q.getByLabelText(/الاسم الأول/), first);
  await user.click(q.getByRole("radio", { name: "أنثى" }));
  await user.type(q.getByLabelText(/تاريخ الميلاد/), "2018-03-14");
  const place = girlSection();
  await user.click(q.getByRole("combobox", { name: /الصف والشعبة/ }));
  const list = await screen.findByRole("listbox");
  await user.click(
    within(list).getByRole("option", {
      name: new RegExp(`^${place.grade.name} - ${place.section.name}`),
    }),
  );
}

async function newGuardian(user: User, name: string, phone: string) {
  await user.type(await screen.findByLabelText(/رقم هاتف ولي الأمر/), phone);
  await user.type(await screen.findByLabelText(/اسم ولي الأمر الكامل/), name);
}

/** The first payment opens after the save; «لاحقاً» goes on. */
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

describe("<RegisterFamilySheet> (DEC-042)", () => {
  it("a new guardian with two children: sibling discount on all, one save, dates over the total", async () => {
    const { user, router } = renderSheet();
    expect(
      screen.getByRole("radio", { name: "ولي أمر جديد" }),
    ).toHaveAttribute("aria-checked", "true");
    await newGuardian(user, "سامي علي الغامدي", "0501112233");
    await user.click(screen.getByRole("button", { name: "التالي" }));
    await screen.findByRole("region", { name: "الابن 1" });

    await fillChild(user, 0, "ليان");
    await user.click(screen.getByRole("button", { name: "إضافة ابن آخر" }));
    await fillChild(user, 1, "نورة");
    await user.click(screen.getByRole("button", { name: "التالي" }));

    const box = await screen.findByRole(
      "region",
      { name: "خصم الإخوة" },
      { timeout: 6000 },
    );
    expect(box).toHaveTextContent(/يوفّر على الأسرة/);
    await user.click(
      within(box).getByRole("button", { name: "تطبيق لكل الأبناء" }),
    );
    expect(box).toHaveTextContent("طُبّق الخصم");
    expect(
      screen.getByRole("heading", { name: /مواعيد الدفع للأسرة كلها/ }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "حفظ التسجيل" }));
    await putOffFirstPayment(user);

    await waitFor(
      () => expect(router.state.location.pathname).toMatch(/^\/families\//),
      { timeout: 5000 },
    );
    const familyId = router.state.location.pathname.split("/")[2];
    const charges = seed.db.charges.filter((c) => c.familyAccountId === familyId);
    expect(new Set(charges.map((c) => c.studentId)).size).toBe(2);
    expect(
      seed.db.chargeAdjustments.some(
        (a) => a.kind === "sibling" && charges.some((c) => c.id === a.chargeId),
      ),
    ).toBe(true);
  }, 60000);

  it("«التالي» pressed right after typing the phone waits for the check instead of being lost", async () => {
    const { user } = renderSheet();
    await user.type(await screen.findByLabelText(/اسم ولي الأمر الكامل/), "سامي علي الغامدي");
    // The phone is typed last: its duplicate check (debounced) is still pending at the click.
    await user.type(await screen.findByLabelText(/رقم هاتف ولي الأمر/), "0501112299");
    await user.click(screen.getByRole("button", { name: "التالي" }));
    expect(
      await screen.findByRole("region", { name: "الابن 1" }, { timeout: 4000 }),
    ).toBeInTheDocument();
  }, 20000);

  it("a phone that belongs to a guardian shows the link card and blocks until decided", async () => {
    const family = seed.db.familyAccounts.find(
      (f) => f.id === seed.scenarios.families.threeKids,
    );
    const guardian = seed.db.guardians.find((g) => g.id === family?.guardianId);
    if (!guardian) throw new Error("no guardian");
    const { user } = renderSheet();
    await newGuardian(user, "اسم آخر تماماً", localPhone(guardian.phone));
    const card = await screen.findByRole(
      "region",
      { name: "رقم مسجّل لولي أمر" },
      { timeout: 4000 },
    );
    expect(card).toHaveTextContent(guardian.fullName);
    expect(card).toHaveTextContent(/أبناؤه المسجّلون: 3/);
    expect(card).toHaveTextContent("هل تربط التسجيل بهذا الولي؟");
    // No going on with the duplicate until the user decides.
    await user.click(screen.getByRole("button", { name: "التالي" }));
    expect(screen.queryByRole("region", { name: "الابن 1" })).toBeNull();
    // «نعم اربطه» turns it into the registered guardian.
    await user.click(within(card).getByRole("button", { name: "نعم اربطه" }));
    expect(await screen.findByText(/يُحسب الخصم على الجميع/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "التالي" }));
    expect(
      await screen.findByRole("region", { name: "الابن 1" }),
    ).toBeInTheDocument();
  }, 30000);

  /** Goes on through the fees and saves, then the new family's page. */
  async function saveAll(user: User, router: ReturnType<typeof renderSheet>["router"]) {
    await user.click(screen.getByRole("button", { name: "التالي" }));
    await user.click(
      await screen.findByRole("button", { name: "حفظ التسجيل" }, { timeout: 6000 }),
    );
    await putOffFirstPayment(user);
    await waitFor(
      () => expect(router.state.location.pathname).not.toBe("/"),
      { timeout: 5000 },
    );
  }

  it("a second phone, the way to be reached, another guardian and the child's health, all in one save (DEC-053)", async () => {
    const { user, router } = renderSheet();
    await newGuardian(user, "سامي علي الغامدي", "0501112233");
    await user.type(screen.getByLabelText(/رقم هاتف آخر/), "0501112244");
    await user.click(screen.getByRole("combobox", { name: /وسيلة التواصل المفضلة/ }));
    await user.click(await screen.findByRole("option", { name: "بريد إلكتروني" }));
    await user.click(screen.getByRole("button", { name: "إضافة ولي أمر آخر" }));
    const other = within(screen.getByRole("region", { name: "ولي أمر آخر" }));
    await user.type(other.getByLabelText(/رقم هاتف ولي الأمر/), "0501112233");
    await user.type(other.getByLabelText(/اسم ولي الأمر الكامل/), "نورة سعد الغامدي");

    // The e-mail is asked for, and two people cannot have one phone.
    await user.click(screen.getByRole("button", { name: "التالي" }));
    expect(await screen.findByText(/اكتب بريداً إلكترونياً صحيحاً/, {}, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByText(/هذا رقم ولي الأمر الأول/)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/^البريد الإلكتروني/), "sami@example.com");
    await user.clear(other.getByLabelText(/رقم هاتف ولي الأمر/));
    await user.type(other.getByLabelText(/رقم هاتف ولي الأمر/), "0501112255");
    await user.click(screen.getByRole("button", { name: "التالي" }));

    const card = within(await screen.findByRole("region", { name: "الابن 1" }, { timeout: 4000 }));
    await fillChild(user, 0, "ليان");
    await user.click(card.getByRole("button", { name: /الصحة ومن لا يُسمح له بالاستلام/ }));
    await user.type(card.getByLabelText(/^الأدوية/), "بخاخ الربو");
    await user.click(card.getByRole("button", { name: "إضافة شخص" }));
    await user.type(card.getByLabelText(/^الاسم(?! الأول)/), "خالد سعد");
    // A half-filled row is asked to be finished, in the open section.
    await user.click(screen.getByRole("button", { name: "التالي" }));
    expect(await card.findByText("اكتب السبب")).toBeInTheDocument();
    await user.type(card.getByLabelText(/^السبب/), "قرار محكمة");
    await saveAll(user, router);

    const { guardians, studentGuardians, studentSensitive } = seed.db;
    const father = guardians.find((g) => g.phone === "+966501112233");
    const mother = guardians.find((g) => g.phone === "+966501112255");
    expect(father).toMatchObject({
      altPhone: "+966501112244",
      preferredContact: "email",
      email: "sami@example.com",
    });
    const links = studentGuardians.filter((l) => l.guardianId === mother?.id);
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ relation: "mother", isPayer: false });
    expect(
      studentSensitive.find((x) => x.studentId === links[0]?.studentId),
    ).toMatchObject({
      medications: "بخاخ الربو",
      allergies: null,
      pickupRestrictions: [{ personName: "خالد سعد", reason: "قرار محكمة" }],
    });
  }, 60000);

  it("the other guardian can be removed again, and is optional", async () => {
    const { user } = renderSheet();
    await newGuardian(user, "سامي علي الغامدي", "0501112233");
    await user.click(screen.getByRole("button", { name: "إضافة ولي أمر آخر" }));
    await user.click(screen.getByRole("button", { name: "حذف ولي الأمر الآخر" }));
    expect(screen.queryByRole("region", { name: "ولي أمر آخر" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "التالي" }));
    expect(
      await screen.findByRole("region", { name: "الابن 1" }, { timeout: 4000 }),
    ).toBeInTheDocument();
  }, 30000);

  it("the registered payer is found by the school's number", async () => {
    const account = seed.db.familyAccounts.find(
      (f) => f.id === seed.scenarios.families.threeKids,
    );
    const guardian = seed.db.guardians.find((g) => g.id === account?.guardianId);
    if (!account || !guardian) throw new Error("no family");
    const { user } = renderSheet();
    await user.click(await screen.findByRole("radio", { name: "ولي أمر مسجّل" }));
    await user.type(screen.getByLabelText(/ابحث باسم ولي الأمر/), account.payerNumber);
    await user.click(
      await screen.findByRole(
        "button",
        { name: `متابعة مع ${guardian.fullName}` },
        { timeout: 4000 },
      ),
    );
    expect(await screen.findByText(/يُحسب الخصم على الجميع/)).toBeInTheDocument();
  }, 30000);

  it("who may not write health notes is not offered them", async () => {
    seed.db.permissions = seed.db.permissions.filter(
      (p) => p.resource !== "student_sensitive",
    );
    const account = seed.db.familyAccounts.find(
      (f) => f.id === seed.scenarios.families.threeKids,
    );
    renderSheet(account?.guardianId ?? null);
    const card = await screen.findByRole("region", { name: "الابن 1" });
    expect(within(card).queryByRole("button", { name: /الصحة/ })).toBeNull();
  }, 20000);

  it("«لا، رقم مختلف» lets the user go on with the same number", async () => {
    const family = seed.db.familyAccounts.find(
      (f) => f.id === seed.scenarios.families.threeKids,
    );
    const guardian = seed.db.guardians.find((g) => g.id === family?.guardianId);
    if (!guardian) throw new Error("no guardian");
    const { user } = renderSheet();
    await newGuardian(user, "اسم آخر تماماً", localPhone(guardian.phone));
    const card = await screen.findByRole(
      "region",
      { name: "رقم مسجّل لولي أمر" },
      { timeout: 4000 },
    );
    await user.click(within(card).getByRole("button", { name: "لا، رقم مختلف" }));
    await user.click(screen.getByRole("button", { name: "التالي" }));
    expect(
      await screen.findByRole("region", { name: "الابن 1" }),
    ).toBeInTheDocument();
  }, 30000);

  it("«إضافة ابن» starts at the children with the guardian known", async () => {
    const family = seed.db.familyAccounts.find(
      (f) => f.id === seed.scenarios.families.threeKids,
    );
    const { user } = renderSheet(family?.guardianId ?? null);
    expect(
      await screen.findByRole("region", { name: "الابن 1" }),
    ).toBeInTheDocument();
    await fillChild(user, 0, "ريم");
    await user.click(screen.getByRole("button", { name: "التالي" }));
    // He is the fourth child: the discount is offered over the earlier three.
    const box = await screen.findByRole(
      "region",
      { name: "خصم الإخوة" },
      { timeout: 6000 },
    );
    expect(box).toHaveTextContent(/الأخ الثالث|الثالث/);
    expect(screen.getByText(/لديه 3 من الأبناء المسجّلين/)).toBeInTheDocument();
  }, 40000);

  it("a clerk who may not grant sees the offer and who gives it, with no apply button", async () => {
    useAppContext.setState({ currentUserId: seed.users.financeAffairs });
    seed.db.school.financePolicy.discountGrantRoles = ["owner"];
    const family = seed.db.familyAccounts.find(
      (f) => f.id === seed.scenarios.families.threeKids,
    );
    const { user } = renderSheet(family?.guardianId ?? null);
    await screen.findByRole("region", { name: "الابن 1" });
    await fillChild(user, 0, "ريم");
    await user.click(screen.getByRole("button", { name: "التالي" }));
    const box = await screen.findByRole(
      "region",
      { name: "خصم الإخوة" },
      { timeout: 6000 },
    );
    expect(box).toHaveTextContent("الخصم يمنحه المالك أو المحاسب");
    expect(
      within(box).queryByRole("button", { name: "تطبيق لكل الأبناء" }),
    ).toBeNull();
  }, 40000);

  it("keeps the number as typed in Western digits", async () => {
    const { user } = renderSheet();
    const phone = await screen.findByLabelText(/رقم هاتف ولي الأمر/);
    await user.type(phone, "٠٥٠١٢٣٤٥٦٧");
    expect(phone).toHaveValue("0501234567");
    expect(phone).toHaveAttribute("dir", "ltr");
  });

  it("asks before closing with unsaved edits", async () => {
    const { user } = renderSheet();
    await user.type(await screen.findByLabelText(/رقم هاتف ولي الأمر/), "0501112255");
    await user.click(screen.getByRole("button", { name: "إلغاء" }));
    expect(await screen.findByText("تجاهل التعديلات؟")).toBeInTheDocument();
  });

  it("gender is two visible buttons", async () => {
    const family = seed.db.familyAccounts.find(
      (f) => f.id === seed.scenarios.families.threeKids,
    );
    const { user } = renderSheet(family?.guardianId ?? null);
    const card = await screen.findByRole("region", { name: "الابن 1" });
    const girl = within(card).getByRole("radio", { name: "أنثى" });
    expect(girl).toHaveAttribute("aria-checked", "false");
    await user.click(girl);
    expect(girl).toHaveAttribute("aria-checked", "true");
    expect(within(card).getByRole("radio", { name: "ذكر" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
  }, 20000);
});

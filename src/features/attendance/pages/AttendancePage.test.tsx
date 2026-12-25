import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router";
import { createQueryClient } from "@/lib/queryClient";
import { services, setActorProvider } from "@/services";
import { getDb, resetDb } from "@/mocks/db";
import type { Seed } from "@/mocks/seed";
import { ATTENDANCE_REASON, sheetVersion } from "@/shared/attendance";
import { useAppContext } from "@/stores/appContext";
import { UiProviders } from "@/test/render";
import AttendancePage from "./AttendancePage";

let seed: Seed;

const act = (userId: string) =>
  useAppContext.setState({
    currentUserId: userId,
    branch: seed.scenarios.branches.riyadh,
    academicYearId: seed.scenarios.currentYear,
  });

const DAY_OFF = /اليوم الجمعة إجازة/;
const Address = () => <output>{useLocation().search}</output>;

const show = (query = "") =>
  render(
    <QueryClientProvider client={createQueryClient()}>
      <UiProviders>
        <MemoryRouter initialEntries={[`/attendance${query}`]}>
          <AttendancePage />
          <Address />
        </MemoryRouter>
      </UiProviders>
    </QueryClientProvider>,
  );

const day = (date?: string) =>
  services.attendance.day({
    branchId: seed.scenarios.branches.riyadh,
    academicYearId: seed.scenarios.currentYear,
    ...(date ? { date } : {}),
  });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-24T09:00:00Z")); // a Thursday
  seed = resetDb("all");
  setActorProvider(() => useAppContext.getState().currentUserId);
  act(seed.users.branchManager);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("AttendancePage", () => {
  it("records a section with everyone present but the one marked away", async () => {
    const user = userEvent.setup();
    show();
    const [record] = await screen.findAllByRole("button", {
      name: /^تسجيل حضور/,
    });
    await user.click(record!);
    const sheet = await screen.findByRole("dialog");
    const [first] = await within(sheet).findAllByRole("group");
    await user.click(within(first!).getByRole("radio", { name: "غائب" }));
    await user.type(within(first!).getByRole("textbox"), "لم يتصل أهله");
    await user.click(within(sheet).getByRole("button", { name: "حفظ الحضور" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    const d = await day();
    expect(d.counts.absent).toBe(1);
    expect(d.sections.filter((s) => s.session)).toHaveLength(1);
    expect(
      await screen.findByRole("button", { name: /^تعديل حضور/ }),
    ).toBeInTheDocument();
    expect(
      getDb().attendanceRecords.some((r) => r.note === "لم يتصل أهله"),
    ).toBe(true);
  });

  it("asks why before an earlier day is corrected", async () => {
    const user = userEvent.setup();
    show("?date=2026-12-03");
    const [edit] = await screen.findAllByRole("button", {
      name: /^تعديل حضور/,
    });
    await user.click(edit!);
    const sheet = await screen.findByRole("dialog");
    await user.click(
      await within(sheet).findByRole("button", { name: "حفظ التعديل" }),
    );
    expect(
      await within(sheet).findByText(ATTENDANCE_REASON),
    ).toBeInTheDocument();
    await user.type(within(sheet).getByLabelText(/^سبب التعديل/), "خطأ إدخال");
    await user.click(
      within(sheet).getByRole("button", { name: "حفظ التعديل" }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });

  it("opens the section the home page points at, and closes it for good", async () => {
    const user = userEvent.setup();
    const target = (await day()).sections[0]!;
    show(`?open=${target.sectionId}`);
    const sheet = await screen.findByRole("dialog", {
      name: new RegExp(target.sectionName),
    });
    await user.click(await within(sheet).findByRole("button", { name: "إلغاء" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });

  it("shows a teacher their own sections alone", async () => {
    act(seed.users.teacher);
    const mine = (await day()).sections;
    show();
    expect(
      await screen.findAllByRole("button", { name: /^تسجيل حضور/ }),
    ).toHaveLength(mine.length);
    expect(mine.length).toBeLessThan(
      getDb().sections.filter(
        (s) => s.academicYearId === seed.scenarios.currentYear,
      ).length,
    );
  });

  it("lists the absences of a period, to print for who may export", async () => {
    show("?tab=report&p=custom&from=2026-11-15&to=2026-12-03");
    expect(
      await screen.findByRole("heading", { name: "الطلاب الأكثر غياباً" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "تصدير وطباعة" }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("table").length).toBeGreaterThanOrEqual(2);
  });

  it("keeps the export from a teacher", async () => {
    act(seed.users.teacher);
    show("?tab=report&p=custom&from=2026-11-15&to=2026-12-03");
    await screen.findByRole("heading", { name: "الطلاب الأكثر غياباً" });
    expect(
      screen.queryByRole("button", { name: "تصدير وطباعة" }),
    ).not.toBeInTheDocument();
  });

  it("on a Friday says it is a day off, over the day before", async () => {
    vi.setSystemTime(new Date("2026-12-25T09:00:00Z"));
    const page = show();
    expect(await screen.findByText(DAY_OFF)).toHaveTextContent(
      "اليوم الجمعة إجازة. يمكنك إكمال الأيام السابقة.",
    );
    expect(screen.getByText(/24 ديسمبر 2026/)).toBeInTheDocument();
    page.unmount();

    // Who only looks on is not told to record.
    seed.db.permissions = seed.db.permissions.filter(
      (p) => p.resource !== "attendance" || p.action === "view",
    );
    show();
    expect(await screen.findByText(DAY_OFF)).toHaveTextContent(
      /^اليوم الجمعة إجازة\.$/,
    );
  });

  it("says nothing about a day off on a school day", async () => {
    show();
    await screen.findAllByRole("button", { name: /^تسجيل حضور/ });
    expect(screen.queryByText(DAY_OFF)).not.toBeInTheDocument();
  });

  it("tells whoever may not see attendance", async () => {
    act(seed.users.accountant);
    show();
    expect((await screen.findAllByText(/صلاحية/)).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /^تسجيل/ })).toBeNull();
  });

  it("shows the month as a calendar and opens the day that is pressed", async () => {
    const user = userEvent.setup();
    show("?tab=calendar");
    expect(
      await screen.findByRole("grid", { name: /ديسمبر 2026/ }),
    ).toBeInTheDocument();
    // Friday is a day off, and what has not come cannot be opened.
    expect(screen.getByRole("button", { name: /25 ديسمبر/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /26 ديسمبر/ })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "الشهر السابق" }));
    expect(
      await screen.findByRole("grid", { name: /نوفمبر 2026/ }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "الشهر التالي" }));
    const third = await screen.findByRole("button", {
      name: /3 ديسمبر.*نسبة الحضور/,
    });
    await user.click(third);
    expect(screen.getByRole("status")).toHaveTextContent("?date=2026-12-03");
  });

  describe("متابعة الغياب", () => {
    /** One student away without an excuse on three days running. */
    const absentThrice = async () => {
      const target = (await day()).sections[0]!;
      let studentId = "";
      for (const date of ["2026-12-21", "2026-12-22", "2026-12-23"]) {
        const s = await services.attendance.getSheet(target.sectionId, date);
        studentId = s.rows[0]!.studentId;
        await services.attendance.save(
          {
            sectionId: target.sectionId,
            date,
            version: sheetVersion(s.session),
            editReason: "تجربة",
            records: s.rows.map((r, i) => ({
              enrollmentId: r.enrollmentId,
              status: i === 0 ? "absent" : "present",
              note: null,
            })),
          },
          crypto.randomUUID(),
        );
      }
      return getDb().students.find((s) => s.id === studentId)!;
    };
    const notices = () =>
      getDb().auditLogs.filter((l) => l.action === "attendance.notify");

    afterEach(() => vi.restoreAllMocks());

    it("opens WhatsApp for the guardian, then records it", async () => {
      const user = userEvent.setup();
      const student = await absentThrice();
      const opened = { opener: window } as unknown as Window;
      const open = vi.spyOn(window, "open").mockReturnValue(opened);
      show("?tab=follow");
      const button = await screen.findByRole("button", {
        name: `إبلاغ ولي أمر ${student.fullName} عبر واتساب`,
      });
      await waitFor(() => expect(button).toBeEnabled());
      await user.click(button);
      const url = decodeURIComponent(String(open.mock.calls[0]?.[0]));
      expect(url).toMatch(/^https:\/\/wa\.me\/\d+/);
      expect(url).toContain(student.fullName);
      expect(opened.opener).toBeNull();
      const told = await screen.findByRole("region", { name: /^أُبلغ ولي الأمر/ });
      expect(within(told).getByText(student.fullName)).toBeInTheDocument();
      expect(notices()).toHaveLength(1);
    });

    it("records nothing when the browser blocks the window", async () => {
      const user = userEvent.setup();
      const student = await absentThrice();
      vi.spyOn(window, "open").mockReturnValue(null);
      show("?tab=follow");
      const button = await screen.findByRole("button", {
        name: `إبلاغ ولي أمر ${student.fullName} عبر واتساب`,
      });
      await waitFor(() => expect(button).toBeEnabled());
      await user.click(button);
      expect(notices()).toHaveLength(0);
    });

    it("lets the owner alone set the limit, and saves only what changed", async () => {
      const user = userEvent.setup();
      act(seed.users.owner);
      show("?tab=follow");
      await user.click(
        await screen.findByRole("button", { name: "إعدادات المتابعة" }),
      );
      const sheet = await screen.findByRole("dialog");
      const limit = within(sheet).getByLabelText(/^عدد أيام الغياب/);
      await user.clear(limit);
      await user.click(within(sheet).getByRole("button", { name: "حفظ" }));
      expect(limit).toHaveAttribute("aria-invalid", "true");
      await user.type(limit, "٥");
      await user.click(within(sheet).getByRole("button", { name: "حفظ" }));
      expect(await screen.findByText(/بلا عذر: 5 أو أكثر/)).toBeInTheDocument();
      expect(getDb().school.attendancePolicy).toMatchObject({
        absenceLimit: 5,
        windowDays: 30,
      });
    });

    it("hides the settings from the others", async () => {
      show("?tab=follow");
      expect(await screen.findByText(/بلا عذر: 3 أو أكثر/)).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "إعدادات المتابعة" }),
      ).not.toBeInTheDocument();
    });
  });

  it("lays a section's month out as a register, to print on its side", async () => {
    const user = userEvent.setup();
    act(seed.users.owner);
    show("?tab=section");
    const table = await screen.findByRole("table");
    // 26 school days in December 2026, the name, the days away and the rate.
    expect(within(table).getAllByRole("columnheader")).toHaveLength(30);
    expect(screen.getByText(/^ح = حاضر/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "تصدير وطباعة" }));
    const sheet = await screen.findByRole("dialog", { name: /^كشف حضور/ });
    expect(
      within(sheet).getByRole("button", { name: /طباعة/ }),
    ).toBeInTheDocument();
  });
});

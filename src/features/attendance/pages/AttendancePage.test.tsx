import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { createQueryClient } from "@/lib/queryClient";
import { services, setActorProvider } from "@/services";
import { getDb, resetDb } from "@/mocks/db";
import type { Seed } from "@/mocks/seed";
import { ATTENDANCE_REASON } from "@/shared/attendance";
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

const show = (query = "") =>
  render(
    <QueryClientProvider client={createQueryClient()}>
      <UiProviders>
        <MemoryRouter initialEntries={[`/attendance${query}`]}>
          <AttendancePage />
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

  it("tells whoever may not see attendance", async () => {
    act(seed.users.accountant);
    show();
    expect((await screen.findAllByText(/صلاحية/)).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /^تسجيل/ })).toBeNull();
  });
});

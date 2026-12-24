import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { createQueryClient } from "@/lib/queryClient";
import { setActorProvider } from "@/services";
import { getDb } from "@/mocks/db";
import { buildDemoSeed, type DemoUsers } from "@/mocks/seedDemo";
import { useAppContext } from "@/stores/appContext";
import { UiProviders } from "@/test/render";
import HomePage from "./HomePage";

const NOW = "2026-12-24"; // a Thursday
// The demo school is picked when the mock database is first loaded.
vi.hoisted(() => localStorage.setItem("tabshora.dataset", "demo"));

let demo: ReturnType<typeof buildDemoSeed>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${NOW}T09:00:00Z`));
  demo = buildDemoSeed(NOW);
  setActorProvider(() => useAppContext.getState().currentUserId);
});
afterEach(() => {
  vi.useRealTimers();
});

const show = (who: keyof DemoUsers) => {
  useAppContext.setState({
    currentUserId: demo.users[who],
    branch: demo.scenarios.branchId,
    academicYearId: demo.scenarios.yearId,
  });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <UiProviders>
        <MemoryRouter>
          <HomePage />
        </MemoryRouter>
      </UiProviders>
    </QueryClientProvider>,
  );
};

/** Every block has its figures: nothing left loading, nothing refused. */
const settled = async (firstHeading: string) => {
  await screen.findByRole("heading", { name: firstHeading });
  await waitFor(() =>
    expect(document.querySelector("[aria-busy=true]")).toBeNull(),
  );
  expect(screen.queryByText(/لا تملك صلاحية|تعذّر/)).not.toBeInTheDocument();
  return screen
    .getAllByRole("heading")
    .map((h) => h.textContent ?? "");
};

const MONEY = ["صافي الربح هذا الشهر", "المحصّل مقابل المستحق"];
const ATTENDANCE = ["الغياب والتأخر", "الأكثر غياباً"];

describe("HomePage", () => {
  it.each(["owner", "generalManager"] as const)(
    "gives the %s revenue, profit, students and attendance",
    async (who) => {
      show(who);
      const heads = await settled("المحصّل والمصروف شهرياً");
      expect(heads).toEqual(
        expect.arrayContaining([
          "محصّل هذا الشهر",
          "مصروفات هذا الشهر",
          ...MONEY,
          "عدد الطلاب",
          "نسبة الحضور اليوم",
          "الطلاب حسب الصف",
          "المقصف هذا الشهر",
          "الأكثر تأخراً في السداد",
        ]),
      );
    },
  );

  it("leaves the canteen out for the branch manager", async () => {
    show("branchManager");
    const heads = await settled("المحصّل والمصروف شهرياً");
    expect(heads).toEqual(expect.arrayContaining([...MONEY, "عدد الطلاب"]));
    expect(heads).not.toContain("المقصف هذا الشهر");
  });

  it("gives the accountant the collection, day by day", async () => {
    show("accountant");
    const heads = await settled("المحصّل يوماً بيوم");
    expect(heads).toEqual(
      expect.arrayContaining([
        "محصّل اليوم",
        "المتأخر",
        ...MONEY,
        "طرق الدفع هذا الشهر",
        "المقصف هذا الشهر",
      ]),
    );
    expect(heads).not.toContain("الطلاب حسب الصف");
    expect(heads).not.toContain("نسبة الحضور اليوم");
  });

  it("adds the students for the finance clerk who registers them", async () => {
    show("financeAffairs");
    const heads = await settled("المحصّل يوماً بيوم");
    expect(heads).toEqual(expect.arrayContaining(["الطلاب حسب الصف"]));
    expect(heads).not.toContain("المقصف هذا الشهر");
  });

  it("gives student affairs the students and the attendance, no money", async () => {
    show("studentAffairs");
    const heads = await settled("الغياب والتأخر");
    expect(heads).toEqual(
      expect.arrayContaining([
        "عدد الطلاب",
        "نسبة الحضور اليوم",
        "الغائبون اليوم",
        "شعب لم يُسجَّل حضورها اليوم",
        "الطلاب حسب الصف",
        ...ATTENDANCE,
      ]),
    );
    expect(heads.some((h) => /محصّل|الربح|المتأخر$/.test(h))).toBe(false);
  });

  it("gives the teacher their sections alone", async () => {
    show("teacher");
    const heads = await settled("الغياب والتأخر");
    expect(heads).toEqual(expect.arrayContaining(ATTENDANCE));
    expect(heads).not.toContain("الطلاب حسب الصف");
    const sections = getDb().userRoles.filter(
      (r) => r.userId === demo.users.teacher,
    );
    expect(sections).toHaveLength(2);
  });
});

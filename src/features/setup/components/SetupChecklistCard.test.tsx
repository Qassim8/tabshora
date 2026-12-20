import { beforeEach, describe, expect, it } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { createQueryClient } from "@/lib/queryClient";
import { setActorProvider } from "@/services";
import { resetDb } from "@/mocks/db";
import type { Seed } from "@/mocks/seed";
import { useAppContext } from "@/stores/appContext";
import { useUiStore } from "@/stores/ui";
import { UiProviders } from "@/test/render";
import { SetupChecklistCard } from "./SetupChecklistCard";

let seed: Seed;

beforeEach(() => {
  seed = resetDb("all");
  setActorProvider(() => useAppContext.getState().currentUserId);
  useUiStore.setState({ setupHiddenFor: [] });
});

const renderAs = (userId: string) => {
  useAppContext.setState({
    currentUserId: userId,
    branch: "all",
    academicYearId: seed.scenarios.currentYear,
  });
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <UiProviders>
        <MemoryRouter>
          <SetupChecklistCard />
        </MemoryRouter>
      </UiProviders>
    </QueryClientProvider>,
  );
};

/** Leaves the school set up but with no sections in the current year. */
const withoutSections = () => {
  seed.db.sections = [];
};
const withNothing = () => {
  seed.db.sections = [];
  seed.db.grades = [];
  seed.db.stages = [];
  seed.db.academicYears = [];
  seed.db.branches = [];
  seed.db.school.phone = null;
};

describe("<SetupChecklistCard>", () => {
  it("welcomes the owner and names the next step", async () => {
    withoutSections();
    renderAs(seed.users.owner);
    expect(
      await screen.findByText(
        /مرحباً بك\. خمس خطوات وتصبح مدرستك جاهزة لتسجيل الطلاب/,
      ),
    ).toBeInTheDocument();
    const next = screen.getByRole("listitem", { current: "step" });
    expect(within(next).getByText("الشعب")).toBeInTheDocument();
    expect(
      within(next).getByRole("link", { name: /ابدأ الآن/ }),
    ).toHaveAttribute("href", "/academic/sections");
    expect(screen.getByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "4",
    );
    expect(screen.getByRole("progressbar")).toHaveAttribute(
      "aria-valuemax",
      "5",
    );
  });

  it("starts from the school profile in a school with nothing set up", async () => {
    withNothing();
    renderAs(seed.users.owner);
    const next = await screen.findByRole("listitem", { current: "step" });
    expect(within(next).getByText("بيانات المدرسة")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "0",
    );
  });

  it("can be hidden, and stays hidden for that user", async () => {
    withoutSections();
    const user = userEvent.setup();
    const { unmount } = renderAs(seed.users.owner);
    await user.click(
      await screen.findByRole("button", { name: "إخفاء بطاقة التجهيز" }),
    );
    await waitFor(() =>
      expect(screen.queryByText("تجهيز المدرسة")).not.toBeInTheDocument(),
    );
    expect(useUiStore.getState().setupHiddenFor).toContain(seed.users.owner);
    unmount();
    renderAs(seed.users.owner);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText("تجهيز المدرسة")).not.toBeInTheDocument();
  });

  it("says the school is ready when it is complete and has no student yet", async () => {
    seed.db.students = [];
    renderAs(seed.users.owner);
    expect(
      await screen.findByText("مدرستك جاهزة لتسجيل الطلاب"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "تسجيل أول طالب" }),
    ).toHaveAttribute("href", "/students?register=1");
  });

  it("is absent once the school is set up and has students", async () => {
    renderAs(seed.users.owner);
    await new Promise((r) => setTimeout(r, 100));
    expect(screen.queryByText("تجهيز المدرسة")).not.toBeInTheDocument();
    expect(
      screen.queryByText("مدرستك جاهزة لتسجيل الطلاب"),
    ).not.toBeInTheDocument();
  });

  it("is not shown to a user who cannot do any remaining step", async () => {
    withoutSections();
    renderAs(seed.users.teacher);
    await new Promise((r) => setTimeout(r, 100));
    expect(screen.queryByText("تجهيز المدرسة")).not.toBeInTheDocument();
  });
});

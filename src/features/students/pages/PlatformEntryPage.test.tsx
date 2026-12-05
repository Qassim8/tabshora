import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { configure } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { createQueryClient } from "@/lib/queryClient";
import { services, setActorProvider } from "@/services";
import { resetDb } from "@/mocks/db";
import type { Seed } from "@/mocks/seed";
import { useAppContext } from "@/stores/appContext";
import { UiProviders } from "@/test/render";
import PlatformEntryPage from "./PlatformEntryPage";

vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 8000 });

let seed: Seed;

beforeEach(() => {
  seed = resetDb("all");
  setActorProvider(() => useAppContext.getState().currentUserId);
});

const asUser = (who: keyof Seed["users"], branch: "riyadh" | "jeddah") =>
  useAppContext.setState({
    currentUserId: seed.users[who],
    branch: seed.scenarios.branches[branch],
    academicYearId: seed.scenarios.currentYear,
  });

const platformId = () => {
  const p = seed.db.externalPlatforms[0];
  if (!p) throw new Error("seed: no platform");
  return p.id;
};

const renderPage = (search = "") =>
  render(
    <QueryClientProvider client={createQueryClient()}>
      <UiProviders>
        <MemoryRouter initialEntries={[`/students/platform-entry${search}`]}>
          <PlatformEntryPage />
        </MemoryRouter>
      </UiProviders>
    </QueryClientProvider>,
  );

/** Pending students whose data is complete, so "entered" is allowed. */
async function readyStudents(branch: "riyadh" | "jeddah") {
  const q = await services.platforms.queue({
    platformId: platformId(),
    branchId: seed.scenarios.branches[branch],
    academicYearId: seed.scenarios.currentYear,
  });
  return q.rows.filter((r) => r.status !== "entered" && r.lockedByName === null);
}

describe("platform entry assistant", () => {
  it("shows overall progress, sections and the queue", async () => {
    asUser("owner", "jeddah");
    renderPage();
    expect(await screen.findByText("التقدّم الكلي")).toBeInTheDocument();
    expect(screen.getByText("التقدّم حسب الشعبة")).toBeInTheDocument();
    expect(
      await screen.findByRole("button", { name: /ابدأ الإدخال/ }),
    ).toBeInTheDocument();
  });

  it("copies a field with its button and with Ctrl+Shift+digit", async () => {
    const user = userEvent.setup();
    asUser("owner", "jeddah");
    const ready = (await readyStudents("jeddah"))[0];
    if (!ready) throw new Error("no student");
    renderPage(`?platform=${platformId()}&student=${ready.studentId}`);
    // The second field of the example platform is the first name.
    await user.click(await screen.findByRole("button", { name: "نسخ الاسم الأول" }));
    const clicked = await navigator.clipboard.readText();
    expect(ready.fullName.startsWith(clicked)).toBe(true);

    await navigator.clipboard.writeText("");
    fireEvent.keyDown(window, { code: "Digit2", ctrlKey: true, shiftKey: true });
    await waitFor(async () =>
      expect(await navigator.clipboard.readText()).toBe(clicked),
    );
    // The shortcut is shown beside the button.
    expect(screen.getAllByText("Ctrl+Shift+2").length).toBeGreaterThan(0);
  });

  it("'entered → next' marks the student and moves to the following one", async () => {
    const user = userEvent.setup();
    asUser("owner", "jeddah");
    const [a, b] = await readyStudents("jeddah");
    if (!a || !b) throw new Error("need two students");
    renderPage(`?platform=${platformId()}&student=${a.studentId}`);
    expect(
      await screen.findByRole("heading", { name: a.fullName }),
    ).toBeInTheDocument();
    await user.click(
      await screen.findByRole("button", { name: /تم إدخاله ← التالي/ }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("heading", { name: a.fullName })).toBeNull(),
    );
    const after = await services.platforms.queue({
      platformId: platformId(),
      branchId: seed.scenarios.branches.jeddah,
      academicYearId: seed.scenarios.currentYear,
    });
    expect(after.rows.find((r) => r.studentId === a.studentId)?.status).toBe(
      "entered",
    );
  });

  it("Enter does not move on while typing in a field", async () => {
    const user = userEvent.setup();
    asUser("owner", "jeddah");
    const ready = (await readyStudents("jeddah"))[0];
    if (!ready) throw new Error("no student");
    renderPage(`?platform=${platformId()}&student=${ready.studentId}`);
    const reference = await screen.findByLabelText(/الرقم المرجعي/);
    await user.type(reference, "REF-1{Enter}");
    await new Promise((r) => setTimeout(r, 300));
    expect(
      screen.getByRole("heading", { name: ready.fullName }),
    ).toBeInTheDocument();
    const after = await services.platforms.queue({
      platformId: platformId(),
      branchId: seed.scenarios.branches.jeddah,
      academicYearId: seed.scenarios.currentYear,
    });
    expect(after.rows.find((r) => r.studentId === ready.studentId)?.status).toBe(
      ready.status,
    );
  });

  it("Enter marks a student whose only missing field is optional", async () => {
    asUser("owner", "jeddah");
    const ready = (await readyStudents("jeddah")).find((r) => r.missingCount === 0);
    if (!ready) throw new Error("no student without required gaps");
    renderPage(`?platform=${platformId()}&student=${ready.studentId}`);
    await screen.findByRole("heading", { name: ready.fullName });
    fireEvent.keyDown(document.body, { key: "Enter" });
    await waitFor(async () => {
      const q = await services.platforms.queue({
        platformId: platformId(),
        branchId: seed.scenarios.branches.jeddah,
        academicYearId: seed.scenarios.currentYear,
      });
      expect(q.rows.find((r) => r.studentId === ready.studentId)?.status).toBe(
        "entered",
      );
    });
  });

  it("another employee's student is shown as being entered, not opened", async () => {
    asUser("owner", "jeddah");
    const target = (await readyStudents("jeddah"))[0];
    if (!target) throw new Error("no student");
    await services.platforms.acquire(
      platformId(),
      target.studentId,
      seed.scenarios.currentYear,
    );
    asUser("studentAffairs", "jeddah");
    renderPage();
    expect(await screen.findByText(/قيد الإدخال لدى/)).toBeInTheDocument();
  });

  it("is forbidden without the platform permission", async () => {
    asUser("branchManager", "riyadh");
    renderPage();
    await waitFor(() =>
      expect(screen.queryByText("التقدّم الكلي")).not.toBeInTheDocument(),
    );
  });
});

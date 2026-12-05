import { beforeEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router";
import { createQueryClient } from "@/lib/queryClient";
import { setActorProvider } from "@/services";
import { resetDb } from "@/mocks/db";
import type { Seed } from "@/mocks/seed";
import { useAppContext } from "@/stores/appContext";
import { UiProviders } from "@/test/render";
import GuardianProfilePage from "./GuardianProfilePage";
import StudentProfilePage from "./StudentProfilePage";

let seed: Seed;
const MISSING = "6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b";

beforeEach(() => {
  seed = resetDb();
  setActorProvider(() => useAppContext.getState().currentUserId);
  useAppContext.setState({
    currentUserId: seed.users.owner,
    branch: seed.scenarios.branches.riyadh,
    academicYearId: seed.scenarios.currentYear,
  });
});

function renderAt(path: string, route: string, element: React.ReactNode) {
  const router = createMemoryRouter([{ path: route, element }], {
    initialEntries: [path],
  });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <UiProviders>
        <RouterProvider router={router} />
      </UiProviders>
    </QueryClientProvider>,
  );
}

describe("not found", () => {
  it("shows a not-found state with a way back for a missing student", async () => {
    renderAt(
      `/students/${MISSING}`,
      "/students/:studentId",
      <StudentProfilePage />,
    );
    expect(await screen.findByText("الطالب غير موجود")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "العودة إلى القائمة" }),
    ).toHaveAttribute("href", "/students");
    expect(
      screen.queryByRole("button", { name: "إعادة المحاولة" }),
    ).not.toBeInTheDocument();
  });

  it("shows a not-found state for a missing guardian", async () => {
    renderAt(
      `/guardians/${MISSING}`,
      "/guardians/:guardianId",
      <GuardianProfilePage />,
    );
    expect(await screen.findByText("ولي الأمر غير موجود")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "العودة إلى القائمة" }),
    ).toHaveAttribute("href", "/guardians");
  });
});

import { beforeEach, describe, expect, it } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { FormProvider, useForm } from "react-hook-form";
import { MemoryRouter } from "react-router";
import { createQueryClient } from "@/lib/queryClient";
import { SubmitButton } from "@/components/ui/submit-button";
import { setActorProvider } from "@/services";
import { resetDb } from "@/mocks/db";
import type { Seed } from "@/mocks/seed";
import { useAppContext } from "@/stores/appContext";
import { UiProviders } from "@/test/render";
import StudentsListPage from "./StudentsListPage";

let seed: Seed;

function SaveHost() {
  const form = useForm();
  return (
    <FormProvider {...form}>
      <SubmitButton>حفظ</SubmitButton>
    </FormProvider>
  );
}

beforeEach(() => {
  seed = resetDb();
  setActorProvider(() => useAppContext.getState().currentUserId);
});

const renderIn = (
  yearId: string,
  branch: string,
  ui: React.ReactNode = <StudentsListPage />,
) => {
  useAppContext.setState({
    currentUserId: seed.users.owner,
    branch,
    academicYearId: yearId,
  });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <UiProviders>
        <MemoryRouter>{ui}</MemoryRouter>
      </UiProviders>
    </QueryClientProvider>,
  );
};

describe("writes by context", () => {
  it("disables 'تسجيل طالب' in an archived year", async () => {
    renderIn(seed.scenarios.previousYear, seed.scenarios.branches.riyadh);
    const button = await screen.findByRole("button", { name: "تسجيل طالب" });
    await waitFor(() => expect(button).toBeDisabled());
    // Let the year load: it must stay disabled once the year is known.
    await new Promise((r) => setTimeout(r, 1000));
    expect(screen.getByRole("button", { name: "تسجيل طالب" })).toBeDisabled();
  });

  it("disables 'تسجيل طالب' on all branches", async () => {
    renderIn(seed.scenarios.currentYear, "all");
    const button = await screen.findByRole("button", { name: "تسجيل طالب" });
    await waitFor(() => expect(button).toBeDisabled());
  });

  it("enables it on one branch in the current year", async () => {
    renderIn(seed.scenarios.currentYear, seed.scenarios.branches.riyadh);
    await screen.findByRole("button", { name: "تسجيل طالب" });
    await waitFor(
      () =>
        expect(
          screen.getByRole("button", { name: "تسجيل طالب" }),
        ).toBeEnabled(),
      { timeout: 4000 },
    );
  });

  it("disables a save button in an archived year", async () => {
    renderIn(
      seed.scenarios.previousYear,
      seed.scenarios.branches.riyadh,
      <SaveHost />,
    );
    const save = await screen.findByRole("button", { name: "حفظ" });
    await waitFor(() => expect(save).toBeDisabled());
  });
});

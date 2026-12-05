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
import { UiProviders } from "@/test/render";
import IdentityCompletenessPage from "./IdentityCompletenessPage";

let seed: Seed;

beforeEach(() => {
  seed = resetDb("all");
  setActorProvider(() => useAppContext.getState().currentUserId);
});

const renderPage = (who: keyof Seed["users"]) => {
  useAppContext.setState({
    currentUserId: seed.users[who],
    branch: seed.scenarios.branches.riyadh,
    academicYearId: seed.scenarios.currentYear,
  });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <UiProviders>
        <MemoryRouter>
          <IdentityCompletenessPage />
        </MemoryRouter>
      </UiProviders>
    </QueryClientProvider>,
  );
};

describe("identity completeness page", () => {
  it("shows alerts, section progress and the students table", async () => {
    renderPage("owner");
    expect(await screen.findByText("وثائق تحتاج تجديداً")).toBeInTheDocument();
    expect(screen.getByText("اكتمال الشعب")).toBeInTheDocument();
    expect(
      screen.getAllByRole("progressbar").length,
    ).toBeGreaterThan(0);
    expect(
      await screen.findByRole("button", { name: /تصدير إلى Excel/ }),
    ).toBeInTheDocument();
  });

  it("is forbidden without student_identity:view", async () => {
    renderPage("teacher");
    await waitFor(() =>
      expect(screen.queryByText("اكتمال الشعب")).not.toBeInTheDocument(),
    );
    expect(screen.queryByRole("button", { name: /تصدير/ })).toBeNull();
  });

  it("save moves on to the next incomplete student", async () => {
    const user = userEvent.setup();
    renderPage("owner");
    const first = (await screen.findAllByRole("button", { name: "إكمال" }))[0];
    if (!first) throw new Error("no incomplete student");
    await user.click(first);
    const dialog = await screen.findByRole("dialog");
    const title = await within(dialog).findByText(/S-\d{5}$/);
    const firstNumber = title.textContent;
    await user.click(
      await within(dialog).findByRole("button", { name: "حفظ والتالي" }),
    );
    await waitFor(
      () => {
        const next = screen
          .getByRole("dialog")
          .textContent?.match(/S-\d{5}/)?.[0];
        expect(next).toBeDefined();
        expect(firstNumber).not.toContain(next ?? "");
      },
      { timeout: 6000 },
    );
  });
});

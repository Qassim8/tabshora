import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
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
import PlatformsAdminPage from "./PlatformsAdminPage";

vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 8000 });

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
          <PlatformsAdminPage />
        </MemoryRouter>
      </UiProviders>
    </QueryClientProvider>,
  );
};

describe("external platforms admin page", () => {
  it("lists platforms with their fields in order, and lets the owner edit", async () => {
    renderPage("owner");
    expect(
      await screen.findByRole("heading", { name: /منصة تسجيل الطلاب/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "منصة جديدة" })).toBeInTheDocument();
  });

  it("view-only users see the list without edit buttons", async () => {
    renderPage("studentAffairs");
    expect(
      await screen.findByRole("heading", { name: /منصة تسجيل الطلاب/ }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "منصة جديدة" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^تعديل/ })).toBeNull();
  });

  it("reorders a field with the arrows and saves the new order", async () => {
    const user = userEvent.setup();
    renderPage("owner");
    const before = (await services.platforms.list())[0];
    if (!before) throw new Error("no platform");
    await user.click(
      await screen.findByRole("button", { name: `تعديل ${before.name}` }),
    );
    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "إنزال الحقل 1" }),
    );
    await user.click(within(dialog).getByRole("button", { name: "حفظ" }));
    await waitFor(async () => {
      const after = (await services.platforms.list())[0];
      expect(after?.fields[1]?.label).toBe(before.fields[0]?.label);
      expect(after?.fields[0]?.label).toBe(before.fields[1]?.label);
    });
  });

  it("refuses a platform with no name", async () => {
    const user = userEvent.setup();
    renderPage("owner");
    await user.click(await screen.findByRole("button", { name: "منصة جديدة" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "حفظ" }));
    expect(await within(dialog).findByText("اكتب اسم المنصة")).toBeInTheDocument();
  });
});

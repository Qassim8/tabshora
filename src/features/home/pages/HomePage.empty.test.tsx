import { expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { createQueryClient } from "@/lib/queryClient";
import { setActorProvider } from "@/services";
import { getDb } from "@/mocks/db";
import { useAppContext } from "@/stores/appContext";
import { UiProviders } from "@/test/render";
import HomePage from "./HomePage";

// The empty school is picked when the mock database is first loaded.
vi.hoisted(() => localStorage.setItem("tabshora.dataset", "empty"));

it("a school with nothing set up gets a home that waits for no year", async () => {
  expect(getDb().academicYears).toHaveLength(0);
  setActorProvider(() => useAppContext.getState().currentUserId);
  useAppContext.setState({
    currentUserId: getDb().users[0]!.id,
    branch: "all",
    academicYearId: null,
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
  expect(await screen.findByText("إجراءات سريعة")).toBeInTheDocument();
  await waitFor(() =>
    expect(document.querySelector("[aria-busy=true]")).toBeNull(),
  );
  expect(screen.queryByText("عدد الطلاب")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "إعادة المحاولة" }),
  ).not.toBeInTheDocument();
});

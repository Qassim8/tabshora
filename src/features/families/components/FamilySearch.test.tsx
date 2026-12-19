import { beforeEach, describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { createQueryClient } from "@/lib/queryClient";
import { setActorProvider } from "@/services";
import { resetDb } from "@/mocks/db";
import { payerGuardianId } from "@/mocks/ops/family";
import type { Seed } from "@/mocks/seed";
import { useAppContext } from "@/stores/appContext";
import { UiProviders } from "@/test/render";
import { FamilySearch } from "./FamilySearch";

let seed: Seed;

beforeEach(() => {
  seed = resetDb("all");
  setActorProvider(() => useAppContext.getState().currentUserId);
  useAppContext.setState({
    currentUserId: seed.users.financeAffairs,
    branch: "all",
    academicYearId: seed.scenarios.currentYear,
  });
});

describe("home search (DEC-028)", () => {
  it("shows the payer's card when typing the mother's name", async () => {
    const { db } = seed;
    const link = db.studentGuardians.find(
      (l) => l.relation === "mother" && !l.isPayer,
    );
    const mother = db.guardians.find((g) => g.id === link?.guardianId);
    const payer = db.guardians.find(
      (g) => g.id === payerGuardianId(db, link?.studentId ?? ""),
    );
    if (!mother || !payer) throw new Error("seed: no non-payer mother");
    render(
      <QueryClientProvider client={createQueryClient()}>
        <UiProviders>
          <MemoryRouter>
            <FamilySearch />
          </MemoryRouter>
        </UiProviders>
      </QueryClientProvider>,
    );
    await userEvent
      .setup()
      .type(
        screen.getByRole("searchbox", { name: /ابحث باسم ولي الأمر/ }),
        mother.fullName,
      );
    const card = await screen.findByRole("article", { name: payer.fullName });
    expect(within(card).getByRole("link", { name: payer.fullName })).toHaveAttribute(
      "href",
      expect.stringMatching(/^\/families\//),
    );
    expect(card).toHaveTextContent(`وُجد عبر الأم: ${mother.fullName}`);
    expect(card).toHaveTextContent("المتبقي");
  });
});

import { beforeEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useParams } from "react-router";
import { createQueryClient } from "@/lib/queryClient";
import { setActorProvider } from "@/services";
import { resetDb } from "@/mocks/db";
import { familyByGuardian } from "@/mocks/ops/family";
import type { Seed } from "@/mocks/seed";
import { useAppContext } from "@/stores/appContext";
import { UiProviders } from "@/test/render";
import GuardianRedirectPage from "./GuardianRedirectPage";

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

function FamilyStub() {
  const { familyId } = useParams();
  return <p>صفحة {familyId}</p>;
}

const show = (guardianId: string) =>
  render(
    <QueryClientProvider client={createQueryClient()}>
      <UiProviders>
        <MemoryRouter initialEntries={[`/guardians/${guardianId}`]}>
          <Routes>
            <Route
              path="/guardians/:guardianId"
              element={<GuardianRedirectPage />}
            />
            <Route path="/families/:familyId" element={<FamilyStub />} />
          </Routes>
        </MemoryRouter>
      </UiProviders>
    </QueryClientProvider>,
  );

const motherLink = () => {
  const l = seed.db.studentGuardians.find(
    (x) => x.relation === "mother" && !x.isPayer,
  );
  if (!l) throw new Error("seed: no non-payer mother");
  return l;
};

describe("old guardian links (DEC-028)", () => {
  it("takes a non-payer guardian straight to the payer's page", async () => {
    const { db } = seed;
    const link = motherLink();
    const payerLink = db.studentGuardians.find(
      (l) => l.studentId === link.studentId && l.isPayer,
    );
    const family = familyByGuardian(db, payerLink?.guardianId ?? "");
    show(link.guardianId);
    expect(
      await screen.findByText(`صفحة ${family?.id ?? "-"}`),
    ).toBeInTheDocument();
  });

  it("asks which payer when the children have several", async () => {
    const { db } = seed;
    const link = motherLink();
    const payerLink = db.studentGuardians.find(
      (l) => l.studentId === link.studentId && l.isPayer,
    );
    const family = familyByGuardian(db, payerLink?.guardianId ?? "");
    if (!payerLink || !family) throw new Error("seed: no payer");
    // The mother also pays for a child of her own.
    const kid = db.students.find(
      (s) =>
        !db.studentGuardians.some(
          (l) => l.studentId === s.id && l.guardianId === link.guardianId,
        ),
    );
    const kidPayer = db.studentGuardians.find(
      (l) => l.studentId === kid?.id && l.isPayer,
    );
    if (!kid || !kidPayer) throw new Error("seed: no other child");
    kidPayer.isPayer = false;
    db.studentGuardians.push({
      ...link,
      id: crypto.randomUUID(),
      studentId: kid.id,
      isPayer: true,
    });
    db.familyAccounts.push({
      ...family,
      id: crypto.randomUUID(),
      guardianId: link.guardianId,
      payerNumber: "P-99999",
    });
    show(link.guardianId);
    expect(
      await screen.findByRole("heading", { name: "من يدفع الرسوم؟" }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /.+/ }).length).toBeGreaterThan(
      1,
    );
  });
});

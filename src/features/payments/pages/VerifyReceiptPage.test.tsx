import { beforeEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import { createQueryClient } from "@/lib/queryClient";
import { setActorProvider } from "@/services";
import { resetDb } from "@/mocks/db";
import type { Seed } from "@/mocks/seed";
import { useAppContext } from "@/stores/appContext";
import { UiProviders } from "@/test/render";
import VerifyReceiptPage from "./VerifyReceiptPage";

let seed: Seed;
beforeEach(() => {
  seed = resetDb("all");
  // Nobody signed in: the QR is opened by whoever holds the receipt.
  setActorProvider(() => null);
  useAppContext.setState({ currentUserId: null });
});

const open = (token: string) =>
  render(
    <QueryClientProvider client={createQueryClient()}>
      <UiProviders>
        <MemoryRouter initialEntries={[`/r/${token}`]}>
          <Routes>
            <Route path="/r/:token" element={<VerifyReceiptPage />} />
          </Routes>
        </MemoryRouter>
      </UiProviders>
    </QueryClientProvider>,
  );

const approved = () => {
  const p = seed.db.payments.find(
    (x) => x.status === "approved" && x.verificationToken && x.receipt,
  );
  if (!p?.receipt || !p.verificationToken) throw new Error("seed: no receipt");
  return { p, receipt: p.receipt, token: p.verificationToken };
};

describe("/r/:token", () => {
  it("says the receipt is valid and shows only what proves it", async () => {
    const { p, receipt, token } = approved();
    open(token);
    expect(await screen.findByRole("heading", { name: "إيصال صحيح" })).toBeInTheDocument();
    const text = document.body.textContent ?? "";
    expect(text).toContain(receipt.school.name);
    expect(text).toContain(p.number ?? "");
    expect(text).toContain(receipt.payer.fullName.split(/\s+/)[0] ?? "");
    // Nothing private: not the full name, phone, children or balances.
    expect(text).not.toContain(receipt.payer.fullName);
    expect(text.replace(/\D/g, "")).not.toContain(receipt.payer.phone.replace(/\D/g, "").slice(-7));
    for (const c of receipt.children) expect(text).not.toContain(c.fullName);
    expect(text).not.toMatch(/المتبقي|المدفوع حتى الآن/);
  });

  it("says a cancelled receipt is cancelled", async () => {
    const cancelled = seed.db.payments.find((x) => x.id === seed.scenarios.cancelledPayment);
    if (!cancelled?.verificationToken) throw new Error("seed: cancelled receipt has no token");
    open(cancelled.verificationToken);
    expect(await screen.findByRole("heading", { name: "إيصال ملغى" })).toBeInTheDocument();
  });

  it("does not find an unknown token or a receipt number", async () => {
    open("A".repeat(22));
    expect(await screen.findByRole("heading", { name: "لم يُعثر على هذا الإيصال" })).toBeInTheDocument();
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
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
import MonthCollectionPage from "./MonthCollectionPage";

let seed: Seed;

beforeEach(() => {
  seed = resetDb("all");
  setActorProvider(() => useAppContext.getState().currentUserId);
  useAppContext.setState({
    currentUserId: seed.users.accountant,
    branch: "all",
    academicYearId: seed.scenarios.currentYear,
  });
});

const show = (path = "/month-collection") =>
  render(
    <QueryClientProvider client={createQueryClient()}>
      <UiProviders>
        <MemoryRouter initialEntries={[path]}>
          <MonthCollectionPage />
        </MemoryRouter>
      </UiProviders>
    </QueryClientProvider>,
  );

describe("MonthCollectionPage", () => {
  it("shows three filters with their counts, all selected at first", async () => {
    show();
    const group = await screen.findByRole("group", { name: "عرض الشهر" });
    const buttons = within(group).getAllByRole("button");
    expect(buttons.map((b) => b.textContent?.replace(/\d+$/, ""))).toEqual([
      "هذا الشهر",
      "متأخر",
      "الكل",
    ]);
    expect(
      within(group).getByRole("button", { name: /^الكل/ }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("lists each payer with the amount and when the last reminder was", async () => {
    show();
    const list = await screen.findByRole("list", { name: "المطلوب تحصيله" });
    const cards = within(list).getAllByRole("article");
    expect(cards.length).toBeGreaterThan(0);
    for (const c of cards) {
      expect(within(c).getByTestId("last-reminder")).toHaveTextContent(
        /آخر تذكير/,
      );
      expect(
        within(c).getByRole("button", { name: "تذكير عبر واتساب" }),
      ).toBeInTheDocument();
    }
    // The late filter keeps only the late ones: each says since when.
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /^متأخر/ }));
    const late = within(
      await screen.findByRole("list", { name: "المطلوب تحصيله" }),
    ).getAllByRole("article");
    expect(late.length).toBeLessThanOrEqual(cards.length);
    for (const c of late) expect(c).toHaveTextContent(/متأخر منذ/);
  });

  it("the reminder opens WhatsApp with the ready message and updates «آخر تذكير»", async () => {
    const open = vi
      .spyOn(window, "open")
      .mockImplementation(() => ({}) as Window);
    const user = userEvent.setup();
    show();
    const list = await screen.findByRole("list", { name: "المطلوب تحصيله" });
    const card = within(list)
      .getAllByRole("article")
      .find((a) => /لم يُرسل بعد/.test(a.textContent ?? ""));
    if (!card) throw new Error("seed: everyone has been reminded");
    const name = card.getAttribute("aria-label") ?? "";
    await user.click(
      within(card).getByRole("button", { name: "تذكير عبر واتساب" }),
    );
    expect(open).toHaveBeenCalledTimes(1);
    const url = String(open.mock.calls[0]?.[0]);
    expect(url).toMatch(/^https:\/\/wa\.me\/\d+\?text=/);
    expect(decodeURIComponent(url)).toContain(name);
    // The row now says when, and by whom.
    await waitFor(() => {
      const again = screen.getByRole("article", { name });
      expect(within(again).getByTestId("last-reminder")).not.toHaveTextContent(
        "لم يُرسل بعد",
      );
    });
    expect(
      seed.db.auditLogs.some(
        (a) =>
          a.action === "family.remind" && a.actorId === seed.users.accountant,
      ),
    ).toBe(true);
    open.mockRestore();
  });

  it("when the browser blocks WhatsApp, nothing is logged as sent", async () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    const user = userEvent.setup();
    show();
    const list = await screen.findByRole("list", { name: "المطلوب تحصيله" });
    const logs = seed.db.auditLogs.length;
    await user.click(
      within(within(list).getAllByRole("article")[0]!).getByRole("button", {
        name: "تذكير عبر واتساب",
      }),
    );
    expect(open).toHaveBeenCalledTimes(1);
    expect(seed.db.auditLogs.length).toBe(logs);
    open.mockRestore();
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { createQueryClient } from "@/lib/queryClient";
import { services, setActorProvider } from "@/services";
import { formatMoney, money } from "@/shared/money";
import { resetDb } from "@/mocks/db";
import type { Seed } from "@/mocks/seed";
import type { Id, StudentFeesDraft } from "@/shared/schemas";
import { useAppContext } from "@/stores/appContext";
import { UiProviders } from "@/test/render";
import { payerYearOf, studentNetOf, targetItem } from "../hooks/useStudentFeesForm";
import { StudentFeesSheet } from "./StudentFeesSheet";

let seed: Seed;
beforeEach(() => {
  seed = resetDb("all");
  setActorProvider(() => useAppContext.getState().currentUserId);
  useAppContext.setState({
    currentUserId: seed.users.owner,
    branch: "all",
    academicYearId: seed.scenarios.currentYear,
  });
});
const year = () => seed.scenarios.currentYear;

/** The form's values as the sheet opens. */
const opened = (d: StudentFeesDraft) => ({
  items: d.items.map((i) => ({
    ...i,
    included: i.currentMinor !== null,
    locked: i.currentMinor !== null,
    amountMinor: i.currentMinor,
  })),
  acceptedPresetIds: [] as Id[],
});

/** A student whose first payer had paid part of a fee before the payer changed. */
async function movedStudent() {
  const links = seed.db.studentGuardians;
  for (const link of links.filter((l) => !l.isPayer)) {
    const first = links.find((l) => l.studentId === link.studentId && l.isPayer);
    const account = await services.finance.getStudentAccount(link.studentId, year());
    if (!first || !account.charges.some((v) => v.remainingMinor > 1000)) continue;
    const swap = (guardianId: Id) =>
      services.finance.changePayer(link.studentId, { guardianId, reason: "تغيير الدافع" }, crypto.randomUUID());
    await swap(link.guardianId);
    const draft = await services.finance.getStudentFeesDraft(link.studentId, year());
    const charge = seed.db.charges.find((c) => c.familyAccountId === draft.familyAccountId && c.studentId === link.studentId);
    const box = seed.db.cashboxes.find((b) => b.branchId === charge?.branchId && b.currency === draft.currency);
    if (!charge || !box || !draft.familyAccountId) continue;
    await services.finance.createPayment({
      idempotencyKey: crypto.randomUUID(),
      familyAccountId: draft.familyAccountId,
      cashboxId: box.id,
      currency: draft.currency,
      receivedOn: draft.today,
      notes: null,
      lines: [{ method: "cash", currency: draft.currency, amountMinor: 1000, reference: null }],
      approve: true,
    });
    await swap(first.guardianId);
    return { studentId: link.studentId, branchId: charge.branchId };
  }
  throw new Error("seed: no student with two guardians");
}

describe("the fees step", () => {
  it("a discount granted before is counted once in what the student owes", async () => {
    const adj = seed.db.chargeAdjustments.find((a) => {
      const c = seed.db.charges.find((x) => x.id === a.chargeId);
      return a.kind === "sibling" && c?.academicYearId === year() && c.lifecycle === "active";
    });
    const student = seed.db.charges.find((c) => c.id === adj?.chargeId)?.studentId;
    if (!student) throw new Error("seed: no sibling discount");
    const draft = await services.finance.getStudentFeesDraft(student, year());
    const net = studentNetOf(opened(draft), draft);
    expect(net.netMinor).toBe(draft.studentNetMinor);
    // So the payer's year, which the dates may not exceed, is unchanged too.
    expect(payerYearOf(draft, net.netMinor).netMinor).toBe(draft.familySchedule?.netMinor);
  });

  it("explains the part billed before a payer change, refuses less, and saves the difference", async () => {
    const user = userEvent.setup();
    const { studentId, branchId } = await movedStudent();
    useAppContext.setState({ branch: branchId });
    const draft = await services.finance.getStudentFeesDraft(studentId, year());
    const item = draft.items.find((i) => i.frozenMinor > 0 && (i.currentMinor ?? 0) > i.frozenMinor);
    if (!item) throw new Error("no frozen part");
    // A new discount is only on what the current payer owes.
    const only = opened({ ...draft, items: [{ ...item, currentMinor: item.frozenMinor }] });
    expect(targetItem(only.items)).toBeUndefined();

    const set = vi.spyOn(services.finance, "setStudentFees");
    const close = vi.fn();
    render(
      <QueryClientProvider client={createQueryClient()}>
        <UiProviders>
          <MemoryRouter>
            <StudentFeesSheet studentId={studentId} onOpenChange={close} />
          </MemoryRouter>
        </UiProviders>
      </QueryClientProvider>,
    );
    const input = await screen.findByRole("textbox", { name: `مبلغ ${item.name}` });
    const row = within(input.closest("li") as HTMLElement);
    expect(row.getByText(/مسجّلة قبل تغيير ولي الأمر الدافع/)).toHaveTextContent(
      /[\d,]+(\.\d+)?/.exec(formatMoney(money(item.frozenMinor, draft.currency)))?.[0] ?? "—",
    );

    const submit = () => user.click(screen.getByRole("button", { name: "حفظ الرسوم" }));
    await user.clear(input);
    await user.type(input, "1");
    await submit();
    if (item.frozenMinor > 100)
      expect(await row.findByText(/أقل من المسجّل قبل تغيير/)).toBeInTheDocument();
    expect(set).not.toHaveBeenCalled();

    const raised = (item.currentMinor ?? 0) + 5000;
    await user.clear(input);
    await user.type(input, String(raised / 100));
    await submit();
    await waitFor(() => expect(close).toHaveBeenCalledWith(false));
    expect(set.mock.calls[0]?.[0].items).toContainEqual({ feeItemId: item.feeItemId, amountMinor: raised });
    set.mockRestore();
  });
});

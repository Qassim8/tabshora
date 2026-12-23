import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppError } from "@/shared/errors";
import type { Charge, ChargeAdjustment, ChargeView, Id, StudentGuardian } from "@/shared/schemas";
import { SEED_TODAY } from "@/mocks/seed";
import { parityTargets, type Parity } from "@/test/parity";

/**
 * Cancelling a discount by an opposite row, and the fees after a payer change
 * (DEC-044): the amount is the student's whole yearly fee, what was billed
 * before the change is frozen. On the mock and on the real server.
 */
describe.each(parityTargets)("discounts and frozen fees (%s)", (_kind, make) => {
  let h: Parity;
  beforeEach(async () => {
    h = await make();
    await h.as("owner");
  });
  afterEach(() => h.close());

  const svc = () => h.services;
  const as = (user: Parameters<Parity["as"]>[0]) => h.as(user);
  const fam = () => h.seed.scenarios.families;
  const year = () => h.seed.scenarios.currentYear;
  const key = () => crypto.randomUUID();
  const rejection = async (p: Promise<unknown>): Promise<AppError> => {
    const e = await p.then(
      () => null,
      (x: unknown) => x,
    );
    expect(e).toBeInstanceOf(AppError);
    return e as AppError;
  };
  const refused = async (p: Promise<unknown>, code: string, text: string | RegExp) => {
    const e = await rejection(p);
    expect(e.code).toBe(code);
    expect(e.message).toMatch(text);
  };

  const family = (id: Id) => svc().finance.getFamily(id, year());
  const remaining = async (id: Id) => (await family(id)).summaries[0]?.remainingMinor ?? 0;
  const views = async (id: Id): Promise<ChargeView[]> => (await family(id)).children.flatMap((c) => c.charges);
  const adjustmentsOf = (chargeId: Id) => h.probe.rows<ChargeAdjustment>("chargeAdjustments", { chargeId });
  const dismissals = () => h.probe.rows<{ studentId: Id; presetId: Id; familyAccountId: Id }>("discountSuggestionDismissals");
  const actions = async (entityId: Id) =>
    (await h.probe.rows<{ action: string }>("auditLogs", { entityId })).map((a) => a.action);
  const cancel = (id: Id, reason = "مُنح خطأً", k = key()) => svc().finance.cancelDiscount(id, { reason }, k);
  const give = (chargeId: Id, amountMinor: number, extra: object = {}) =>
    svc().finance.addDiscount(
      { chargeId, kind: "manual", inputMode: "amount", amountMinor, percent: null, presetId: null, reason: "خصم استثنائي", ...extra },
      key(),
    );
  const boxOf = (c: Charge) => {
    const box = h.seed.db.cashboxes.find((b) => b.branchId === c.branchId && b.currency === c.currency);
    if (!box) throw new Error("seed: no cashbox");
    return box;
  };
  const pay = async (familyId: Id, amountMinor: number) => {
    const [v] = await views(familyId);
    if (!v) throw new Error("no charge");
    return svc().finance.createPayment({
      idempotencyKey: key(),
      familyAccountId: familyId,
      cashboxId: boxOf(v.charge).id,
      currency: v.charge.currency,
      receivedOn: SEED_TODAY,
      notes: null,
      lines: [{ method: "cash", currency: v.charge.currency, amountMinor, reference: null }],
      approve: true,
    });
  };

  describe("cancelling a discount", () => {
    it("writes one opposite row, once; the discount stays and the amount is owed again", async () => {
      const id = fam().threeKids;
      const [first] = await views(id);
      const before = await family(id);
      const d = await give(first!.charge.id, 5000);
      const row = await cancel(d.id);
      expect(row).toMatchObject({
        chargeId: d.chargeId, kind: "manual", amountMinor: 5000, inputMode: "amount", percent: null, presetId: null,
        reason: "مُنح خطأً", reversesAdjustmentId: d.id,
      });
      const after = await family(id);
      // Nor is it a surcharge: every figure is back, not only the remaining.
      expect(after.summaries).toEqual(before.summaries);
      expect((await adjustmentsOf(d.chargeId)).find((a) => a.id === d.id)).toEqual(d);
      expect(after.log.some((l) => l.description.startsWith("إلغاء") && l.amountMinor === 5000)).toBe(true);
      expect((await actions(d.chargeId)).at(-1)).toBe("charge.adjust_cancel");

      await refused(cancel(d.id), "conflict", "الخصم ملغى من قبل");
      await refused(cancel(row.id), "conflict", "لا يُلغى إلا خصم");
      expect((await adjustmentsOf(d.chargeId)).filter((a) => a.reversesAdjustmentId === d.id)).toHaveLength(1);
    });

    it("the same key cancels once and gives the same row", async () => {
      const [v] = await views(fam().threeKids);
      const d = await give(v!.charge.id, 5000);
      const k = key();
      const [a, b] = await Promise.all([cancel(d.id, "مكرر", k), cancel(d.id, "مكرر", k)]);
      expect(b).toEqual(a);
    });

    it("needs a reason and the right to grant discounts", async () => {
      const [v] = await views(fam().threeKids);
      await as("accountant");
      const d = await give(v!.charge.id, 5000);
      await refused(cancel(d.id, "  "), "validation", "سبب إلغاء الخصم مطلوب");
      await refused(cancel(key()), "not_found", "الخصم");
      await h.arrange.financePolicy({ discountGrantRoles: ["owner"] });
      await refused(cancel(d.id), "forbidden", "منح الخصومات");
      await as("owner");
      expect((await cancel(d.id)).amountMinor).toBe(5000);
    });

    it("not on cancelled fees, and never a payer transfer", async () => {
      await h.arrange.financePolicy({ refundPolicy: "manual" });
      const [v] = await views(fam().threeKids);
      const d = await give(v!.charge.id, 100);
      await svc().finance.cancelCharge(v!.charge.id, { reason: "سُجّلت خطأً" }, key());
      await refused(cancel(d.id), "conflict", "رسوم ملغاة");
      await changed();
      const moved = (await h.probe.rows<ChargeAdjustment>("chargeAdjustments")).find((a) => a.kind === "payer_transfer");
      await refused(cancel(moved!.id), "conflict", "لا يُلغى إلا خصم");
    });

    it("money the discount pushed to a sibling stays there; the whole is owed", async () => {
      const id = fam().threeKids;
      const left = await remaining(id);
      await pay(id, left - 3000);
      const paid = (await views(id)).find((v) => v.remainingMinor === 0 && v.paidMinor > 1000);
      const d = await give(paid!.charge.id, 1000);
      expect(await remaining(id)).toBe(2000);
      await cancel(d.id);
      expect(await remaining(id)).toBe(3000);
      for (const v of await views(id)) expect(v.paidMinor).toBeLessThanOrEqual(v.netMinor);
    });

    it("a cancelled staff discount no longer opens «خصم من الراتب»", async () => {
      const id = fam().threeKids;
      await h.arrange.financePolicy({ payrollDeductionForAll: false });
      const allowed = async () => {
        const [v] = await views(id);
        return (await svc().finance.getPaymentDraft(id, year(), v!.charge.branchId)).payrollAllowed;
      };
      expect(await allowed()).toBe(false);
      const [v] = await views(id);
      const d = await give(v!.charge.id, 1000, { kind: "staff_child" });
      expect(await allowed()).toBe(true);
      await cancel(d.id);
      expect(await allowed()).toBe(false);
    });

    it("a cancelled sibling discount is not suggested again by itself, but can be added again", async () => {
      const id = fam().threeKids;
      const sibling = new Set(h.seed.db.discountPresets.filter((p) => p.siblingOrderAtLeast !== null).map((p) => p.id));
      const found = (await views(id)).flatMap((v) => v.adjustments.map((a) => ({ v, a }))).find(({ a }) => sibling.has(a.presetId ?? ""));
      if (!found) throw new Error("seed: no sibling discount");
      const { v, a } = found;
      const student = v.charge.studentId!;
      const draft = () => svc().finance.getStudentFeesDraft(student, year());
      expect((await draft()).appliedPresetIds).toContain(a.presetId);

      await cancel(a.id);
      expect(await dismissals()).toEqual([expect.objectContaining({ studentId: student, presetId: a.presetId, familyAccountId: id })]);
      expect((await family(id)).discountAlerts.filter((x) => x.studentId === student && x.presetId === a.presetId)).toEqual([]);
      const after = await draft();
      expect(after.appliedPresetIds).not.toContain(a.presetId);
      expect(after.suggestedPresetIds).not.toContain(a.presetId);

      // Asked for by hand, it is granted, and may be cancelled again.
      const again = await give(v.charge.id, 0, { kind: "sibling", inputMode: "percent", amountMinor: null, percent: a.percent, presetId: a.presetId });
      expect(again.amountMinor).toBe(a.amountMinor);
      expect((await draft()).appliedPresetIds).toContain(a.presetId);
      await cancel(again.id);
      expect(await dismissals()).toHaveLength(1);
    });
  });

  /** A student with unpaid fees whose payer has just changed. */
  async function changed() {
    const links = h.seed.db.studentGuardians;
    for (const link of links.filter((l) => !l.isPayer)) {
      const first = links.find((l) => l.studentId === link.studentId && l.isPayer);
      const account = await svc().finance.getStudentAccount(link.studentId, year());
      const own = account.charges.filter((v) => v.charge.familyAccountId === account.familyAccountId && v.remainingMinor > 0);
      if (!first || own.length === 0 || !account.familyAccountId) continue;
      const asked = await svc().finance.getStudentFeesDraft(link.studentId, year());
      await svc().finance.changePayer(link.studentId, { guardianId: link.guardianId, reason: "انفصال الوالدين" }, key());
      return { student: link.studentId, first: first.guardianId, oldFamily: account.familyAccountId, second: link.guardianId, asked };
    }
    throw new Error("seed: no student with two guardians and unpaid fees");
  }
  const save = async (student: Id, items: { feeItemId: Id; amountMinor: number }[], discounts: object[] = []) => {
    const d = await svc().finance.getStudentFeesDraft(student, year());
    return svc().finance.setStudentFees(
      { studentId: student, enrollmentId: d.enrollmentId ?? "", items, discounts: discounts as never, schedule: "keep", scheduleLines: null },
      key(),
    );
  };

  describe("the fees after a payer change", () => {
    /** Someone whose first payer has paid part of a fee. */
    const partPaid = async () => {
      const c = await changed();
      const draft = await svc().finance.getStudentFeesDraft(c.student, year());
      const item = draft.items.find((i) => i.frozenMinor > 0 && (i.currentMinor ?? 0) > i.frozenMinor);
      return { ...c, draft, item };
    };
    const setUp = async () => {
      const r = await partPaid();
      if (r.item) return { ...r, item: r.item };
      // Nothing was paid: pay part on the new payer, then change back.
      const newFamily = r.draft.familyAccountId!;
      await pay(newFamily, 1000);
      await svc().finance.changePayer(r.student, { guardianId: r.first, reason: "عاد الأب للسداد" }, key());
      const draft = await svc().finance.getStudentFeesDraft(r.student, year());
      const item = draft.items.find((i) => i.frozenMinor > 0 && (i.currentMinor ?? 0) > i.frozenMinor);
      if (!item) throw new Error("no frozen part");
      return { ...r, oldFamily: newFamily, draft, item };
    };

    it("shows the whole fee and its frozen part; saving it as it is changes nothing", async () => {
      const { student, asked, draft, item } = await setUp();
      expect(draft.items.map((i) => i.currentMinor)).toEqual(asked.items.map((i) => i.currentMinor));
      const charges = await h.probe.rows("charges");
      await save(student, [{ feeItemId: item.feeItemId, amountMinor: item.currentMinor! }]);
      expect(await h.probe.rows("charges")).toHaveLength(charges.length);
    });

    it("a raise is on the current payer alone, and never below the frozen part", async () => {
      const { student, oldFamily, draft, item } = await setUp();
      const now = draft.familyAccountId!;
      const [mine, theirs] = [await remaining(now), await remaining(oldFamily)];
      await save(student, [{ feeItemId: item.feeItemId, amountMinor: item.currentMinor! + 20000 }]);
      expect(await remaining(now)).toBe(mine + 20000);
      expect(await remaining(oldFamily)).toBe(theirs);
      const next = (await svc().finance.getStudentFeesDraft(student, year())).items.find((i) => i.feeItemId === item.feeItemId);
      expect(next).toMatchObject({ currentMinor: item.currentMinor! + 20000, frozenMinor: item.frozenMinor });

      await refused(save(student, [{ feeItemId: item.feeItemId, amountMinor: item.frozenMinor - 1 }]), "validation", "قبل تغيير ولي الأمر الدافع");
      await refused(save(student, [{ feeItemId: item.feeItemId, amountMinor: item.frozenMinor }]), "validation", "لا يُبقي شيئاً");
      expect(await remaining(now)).toBe(mine + 20000);
    });

    it("with nothing left on the current payer, a raise is a new charge for the difference", async () => {
      const { student, draft, item } = await setUp();
      const now = draft.familyAccountId!;
      // Unpaid ones only: a charge that holds money of this payer stays.
      const mine = (await svc().finance.getStudentAccount(student, year())).charges.filter(
        (v) => v.charge.familyAccountId === now && v.charge.feeItemId === item.feeItemId && v.charge.lifecycle === "active",
      );
      for (const v of mine) await svc().finance.cancelCharge(v.charge.id, { reason: "أُعيد الاتفاق" }, key());
      const left = (await svc().finance.getStudentFeesDraft(student, year())).items.find((i) => i.feeItemId === item.feeItemId)!;
      const before = await remaining(now);
      await save(student, [{ feeItemId: item.feeItemId, amountMinor: left.currentMinor! + 7000 }]);
      expect(await remaining(now)).toBe(before + 7000);
      const again = (await svc().finance.getStudentFeesDraft(student, year())).items.find((i) => i.feeItemId === item.feeItemId)!;
      expect(again.currentMinor).toBe(left.currentMinor! + 7000);
    });

    it("the former payer's charge takes no discount, no cancelling, and says so", async () => {
      const { student, oldFamily, item } = await setUp();
      const old = (await views(oldFamily)).find((v) => v.charge.studentId === student && v.charge.feeItemId === item.feeItemId);
      expect(old).toMatchObject({ frozen: true });
      expect((await views(fam().threeKids)).every((v) => !v.frozen)).toBe(true);
      await refused(give(old!.charge.id, 1), "conflict", "ولي أمر سابق");
      await refused(svc().finance.cancelCharge(old!.charge.id, { reason: "سُجّلت خطأً" }, key()), "conflict", "ولي أمر سابق");
      for (const a of old!.adjustments.filter((x) => x.kind !== "payer_transfer"))
        await refused(cancel(a.id), "conflict", "ولي أمر سابق");
    });

    it("a percent discount in the step is on the current payer's part", async () => {
      const { student, draft, item } = await setUp();
      const now = draft.familyAccountId!;
      const before = await remaining(now);
      const own = item.currentMinor! - item.frozenMinor;
      await save(
        student,
        [{ feeItemId: item.feeItemId, amountMinor: item.currentMinor! }],
        [{ feeItemId: item.feeItemId, kind: "manual", inputMode: "percent", amountMinor: null, percent: 10, presetId: null, reason: "خصم بعد الانتقال" }],
      );
      expect(before - (await remaining(now))).toBe(Math.round(own / 10));
    });
  });

  it("the payer of now is the link, not the charge", async () => {
    const { student, second } = await changed();
    const [payer] = await h.probe.rows<StudentGuardian>("studentGuardians", { studentId: student, isPayer: true });
    expect(payer?.guardianId).toBe(second);
  });
});

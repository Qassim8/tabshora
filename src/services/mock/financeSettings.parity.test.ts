/**
 * Finance settings (DEC-025/027): fee types, grade prices, ready discounts,
 * policies and message texts, on the mock and on the real server.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppError } from "@/shared/errors";
import type { Id } from "@/shared/schemas";
import { parityTargets, type Parity } from "@/test/parity";

type AuditRow = { action: string };
type PriceRow = { academicYearId: Id; branchId: Id; gradeId: Id; feeItemId: Id; amountMinor: number };

describe.each(parityTargets)("finance settings (%s)", (_kind, make) => {
  let h: Parity;
  beforeEach(async () => {
    h = await make();
    await h.as("owner");
  });
  afterEach(() => h.close());

  const settings = () => h.services.financeSettings;
  const year = () => h.seed.scenarios.currentYear;
  const audits = async (action: string) =>
    (await h.probe.rows<AuditRow>("auditLogs")).filter((a) => a.action === action).length;
  const expectCode = async (p: Promise<unknown>, code: AppError["code"]) => {
    const e: unknown = await p.then(
      () => null,
      (x: unknown) => x,
    );
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).code).toBe(code);
  };
  /** A priced cell of the current year. */
  const cell = async () => {
    const [row] = await h.probe.rows<PriceRow>("priceListEntries", { academicYearId: year() });
    if (!row) throw new Error("seed: no prices");
    return row;
  };
  const save = (c: PriceRow, amountMinor: number | null) =>
    settings().savePriceList({
      academicYearId: c.academicYearId,
      branchId: c.branchId,
      entries: [{ gradeId: c.gradeId, feeItemId: c.feeItemId, amountMinor }],
    });
  const priceOfCell = async (c: PriceRow) =>
    (await settings().getPriceList(c.academicYearId, c.branchId)).find(
      (e) => e.gradeId === c.gradeId && e.feeItemId === c.feeItemId,
    )?.amountMinor;

  it("reads the fee types, discounts, policy, texts and roles", async () => {
    const s = await settings().get();
    expect(s.feeItems.length).toBeGreaterThan(0);
    expect(s.presets.length).toBeGreaterThan(0);
    expect(s.roles.map((r) => r.key)).toContain("owner");
    await h.as("accountant");
    expect((await settings().get()).feeItems).toHaveLength(s.feeItems.length);
  });

  it("changes, keeps and empties a price, auditing only real changes", async () => {
    const c = await cell();
    await save(c, c.amountMinor + 100);
    expect(await priceOfCell(c)).toBe(c.amountMinor + 100);
    await save(c, c.amountMinor + 100);
    expect(await audits("price_list.save")).toBe(1);
    await save(c, null);
    expect(await priceOfCell(c)).toBeUndefined();
    expect(await audits("price_list.save")).toBe(2);
    await save(c, c.amountMinor);
    expect(await priceOfCell(c)).toBe(c.amountMinor);
  });

  it("copies another year's prices into empty cells only", async () => {
    const c = await cell();
    const target = await h.services.academic.createYear({
      name: "2030/2031",
      startDate: "2030-09-01",
      endDate: "2031-06-30",
      terms: [],
    });
    const input = { fromYearId: year(), toYearId: target.id, branchId: c.branchId };
    const mine = async () => (await settings().getPriceList(target.id, c.branchId)).length;
    const before = await mine();
    const { copied } = await settings().copyPriceList(input);
    expect(copied).toBeGreaterThan(0);
    expect(await mine()).toBe(before + copied);
    await expectCode(settings().copyPriceList(input), "validation");
    await expectCode(settings().copyPriceList({ ...input, toYearId: year() }), "validation");
    expect(await audits("price_list.copy")).toBe(1);
  });

  it("adds, renames and archives a fee type; a name is not used twice", async () => {
    const made = await settings().saveFeeItem(null, { name: "رسوم المعمل", kind: "other" });
    await expectCode(settings().saveFeeItem(null, { name: " رسوم المعمل ", kind: "other" }), "conflict");
    expect((await settings().saveFeeItem(made.id, { name: "رسوم المختبر", kind: "other" })).name).toBe("رسوم المختبر");
    expect((await settings().archiveFeeItem(made.id)).archivedAt).not.toBeNull();
    // An archived name is free again.
    await settings().saveFeeItem(null, { name: "رسوم المختبر", kind: "other" });
    expect(await audits("fee_item.create")).toBe(2);
    expect(await audits("fee_item.update")).toBe(1);
    expect(await audits("fee_item.archive")).toBe(1);
  });

  it("adds, edits and archives a ready discount; an amount needs a currency", async () => {
    const base = { name: "خصم أبناء العاملين", kind: "manual" as const, siblingOrderAtLeast: null };
    await expectCode(
      settings().saveDiscountPreset(null, { ...base, type: "amount", value: 500, currency: null }),
      "validation",
    );
    const made = await settings().saveDiscountPreset(null, { ...base, type: "percent", value: 10, currency: null });
    const edited = await settings().saveDiscountPreset(made.id, { ...base, type: "percent", value: 15, currency: null });
    expect(edited.value).toBe(15);
    expect((await settings().archiveDiscountPreset(made.id)).archivedAt).not.toBeNull();
    expect(await audits("discount_preset.create")).toBe(1);
    expect(await audits("discount_preset.archive")).toBe(1);
  });

  it("saves the policy and the message texts", async () => {
    const { policy, templates } = await settings().get();
    await expectCode(
      settings().updatePolicy({ ...policy, discountGrantRoles: ["nobody" as never] }),
      "validation",
    );
    const next = await settings().updatePolicy({ ...policy, siblingOrderBy: "age" });
    expect(next.siblingOrderBy).toBe("age");
    expect((await settings().get()).policy.siblingOrderBy).toBe("age");
    const texts = { ...templates, reminder: `${templates.reminder} شكراً` };
    await settings().updateMessageTemplates(texts);
    expect((await settings().get()).templates).toEqual(texts);
    expect(await audits("finance.policy")).toBe(1);
    expect(await audits("finance.templates")).toBe(1);
  });

  it("only the owner writes", async () => {
    const c = await cell();
    const { policy } = await settings().get();
    for (const who of ["accountant", "branchManager"] as const) {
      await h.as(who);
      await expectCode(save(c, 1000), "forbidden");
      await expectCode(settings().saveFeeItem(null, { name: "رسوم", kind: "other" }), "forbidden");
      await expectCode(settings().updatePolicy(policy), "forbidden");
    }
    expect(await audits("price_list.save")).toBe(0);
    expect(await audits("finance.policy")).toBe(0);
  });
});

import { describe, expect, it } from "vitest";
import type { DiscountPreset, FamilyFeesDraft } from "@/shared/schemas";
import {
  childFeesOf,
  familyTotalsOf,
  proposedFamilyLines,
  toFamilyFeesInput,
  type FamilyFeesValues,
} from "./familyFees";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const preset = (n: number, pct: number): DiscountPreset => ({
  id: id(n),
  name: `خصم ${pct}`,
  kind: "sibling",
  type: "percent",
  value: pct,
  currency: null,
  siblingOrderAtLeast: 2,
  createdAt: "2026-07-01T00:00:00+00:00",
  updatedAt: "2026-07-01T00:00:00+00:00",
  createdBy: id(99),
  archivedAt: null,
});
const items = (tuition: number, books: number) => [
  { feeItemId: id(1), name: "الرسوم الدراسية", kind: "tuition", included: true, amountMinor: tuition },
  { feeItemId: id(2), name: "الكتب", kind: "books", included: true, amountMinor: books },
];
const draftOf = (suggested: string[][], over: Partial<FamilyFeesDraft> = {}): FamilyFeesDraft => ({
  academicYearId: id(50),
  currency: "SAR",
  children: suggested.map((s, i) => ({
    sectionId: id(60 + i),
    items: [],
    siblingOrder: i + 1,
    suggestedPresetIds: s,
  })),
  earlierChildren: [],
  presets: [preset(10, 10), preset(11, 15)],
  siblingOrderBy: "enrollment",
  defaultSchedule: { mode: "installments", count: 4, intervalMonths: 3 },
  hasSchedule: false,
  familySchedule: null,
  today: "2026-09-01",
  scheduleStart: "2026-09-15",
  familyAccountId: null,
  guardianName: null,
  canGrantDiscount: true,
  ...over,
});

describe("the family's fees step", () => {
  it("the discount lands on the tuition, not on the books", () => {
    const d = draftOf([[id(10)]]);
    const r = childFeesOf({ items: items(1_000_00, 200_00), apply: true }, d.children[0]!, d.presets, true);
    expect(r.discountMinor).toBe(100_00);
    expect(r.netMinor).toBe(1_100_00);
  });

  it("nothing is taken off until it is applied, or for someone who may not grant", () => {
    const d = draftOf([[id(10)]]);
    const v = { items: items(1_000_00, 0), apply: false };
    expect(childFeesOf(v, d.children[0]!, d.presets, true).discountMinor).toBe(0);
    expect(childFeesOf({ ...v, apply: true }, d.children[0]!, d.presets, false).discountMinor).toBe(0);
    // The offer is still shown, so the person sees what they are missing.
    expect(childFeesOf(v, d.children[0]!, d.presets, false).offered[0]?.amountMinor).toBe(100_00);
  });

  it("totals add up over the whole family", () => {
    const d = draftOf([[], [id(10)], [id(11)]]);
    const v: FamilyFeesValues = {
      children: [1, 2, 3].map(() => ({ items: items(1_000_00, 0), apply: true })),
      customLines: null,
      datesLater: false,
    };
    const t = familyTotalsOf(v, d);
    expect(t.grossMinor).toBe(3_000_00);
    expect(t.discountMinor).toBe(100_00 + 150_00);
    expect(t.netMinor).toBe(2_750_00);
  });

  it("the proposed dates cover the whole family's total", () => {
    const d = draftOf([[], [id(10)]]);
    const lines = proposedFamilyLines(d, 1_900_00);
    expect(lines).toHaveLength(4);
    expect(lines.reduce((s, l) => s + l.amountMinor, 0)).toBe(1_900_00);
  });

  it("an existing schedule takes the extra on its coming dates only", () => {
    const d = draftOf([[]], {
      hasSchedule: true,
      familySchedule: {
        netMinor: 1_000_00,
        paidMinor: 0,
        lines: [
          { dueDate: "2026-08-01", amountMinor: 500_00, label: "1" },
          { dueDate: "2026-12-01", amountMinor: 500_00, label: "2" },
        ],
      },
    });
    const lines = proposedFamilyLines(d, 400_00);
    expect(lines[0]?.amountMinor).toBe(500_00);
    expect(lines.reduce((s, l) => s + l.amountMinor, 0)).toBe(1_400_00);
  });

  it("refuses a child with no fee chosen, and dates above the total", () => {
    const d = draftOf([[]]);
    const empty: FamilyFeesValues = {
      children: [{ items: items(0, 0).map((r) => ({ ...r, included: false })), apply: false }],
      customLines: null,
      datesLater: false,
    };
    expect(() => toFamilyFeesInput(empty, d)).toThrow(/نوع رسوم/);
    const over: FamilyFeesValues = {
      children: [{ items: items(100_00, 0), apply: false }],
      customLines: [{ dueDate: "2026-10-01", amountMinor: 999_00, label: "x" }],
      datesLater: false,
    };
    expect(() => toFamilyFeesInput(over, d)).toThrow(/مواعيد الدفع/);
  });

  it("«لاحقاً» sends no dates", () => {
    const d = draftOf([[]]);
    const later: FamilyFeesValues = {
      children: [{ items: items(100_00, 0), apply: false }],
      customLines: null,
      datesLater: true,
    };
    expect(toFamilyFeesInput(later, d)).toMatchObject({ schedule: "keep", scheduleLines: null });
  });
});

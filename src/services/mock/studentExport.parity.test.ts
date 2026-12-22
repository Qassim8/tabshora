/**
 * The full students export (§5.4, §13.3): permissions, modules, the audit
 * entry and the rows. Runs on the mock and on the real server; the workbook
 * layout is checked in studentExport.test.ts.
 */
import { afterEach, describe, expect, it } from "vitest";
import type { Id, StudentExportRow } from "@/shared/schemas";
import { AppError } from "@/shared/errors";
import { studentColumns } from "@/features/students/export/studentsWorkbook";
import type { StudentExportParams } from "../contracts";
import { parityTargets, type Parity, type ParityOptions } from "@/test/parity";

const ALL = ["basic", "enrollment", "guardians", "identity", "finance", "sensitive"] as const;

describe.each(parityTargets)("students export (%s)", (_kind, make) => {
  let h: Parity;
  const svc = () => h.services;
  const seed = () => h.seed;
  const start = async (options?: ParityOptions) => {
    h = await make(options);
    await h.as("owner");
  };
  afterEach(() => h.close());

  const exportAll = (branchId: Id | null, extra: Partial<StudentExportParams> = {}) =>
    svc().students.exportAll({
      branchId,
      academicYearId: seed().scenarios.currentYear,
      scope: "all",
      groups: [...ALL],
      ...extra,
    });

  describe("permissions and modules", () => {
    it("needs students:export", async () => {
      await start();
      await h.as("accountant");
      const err = await exportAll(seed().scenarios.branches.riyadh).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(AppError);
      expect((err as AppError).code).toBe("forbidden");
    });

    it("drops groups the caller lacks (branch manager: no identity export)", async () => {
      await start();
      await h.as("branchManager");
      const data = await exportAll(seed().scenarios.branches.riyadh);
      expect(data.groups).toEqual(expect.arrayContaining(["basic", "enrollment", "finance", "sensitive"]));
      expect(data.groups).not.toContain("identity");
      expect(data.students.every((s) => s.identity === null)).toBe(true);
      const headers = studentColumns(data).map((c) => c.header);
      expect(headers).not.toContain("رقم الوثيقة");
      expect(headers.some((x) => x.startsWith("المتبقي"))).toBe(true);
    });

    it("student affairs: no finance, identity allowed, only their branch", async () => {
      await start();
      await h.as("studentAffairs");
      const data = await exportAll(seed().scenarios.branches.jeddah);
      expect(data.groups).not.toContain("finance");
      expect(data.groups).toContain("identity");
      expect(data.students.every((s) => s.finance === null && s.standing === null)).toBe(true);
      expect((await exportAll(seed().scenarios.branches.riyadh)).students).toHaveLength(0);
    });

    it("drops identity and finance when their modules are off", async () => {
      await start({ modules: ["core"] });
      const data = await exportAll(seed().scenarios.branches.riyadh);
      expect(data.groups).not.toContain("identity");
      expect(data.groups).not.toContain("finance");
      const headers = studentColumns(data).map((c) => c.header);
      expect(headers).not.toContain("رقم الوثيقة");
      expect(headers.some((x) => x.startsWith("المتبقي"))).toBe(false);
      // Guardian identity is not in the guardians sheet either.
      expect(data.guardians.every((g) => g.identity === null)).toBe(true);
    });

    it("writes one audit entry with groups, count and scope, never values", async () => {
      await start();
      const before = (await h.probe.rows("auditLogs")).length;
      const data = await exportAll(seed().scenarios.branches.riyadh);
      const audit = await h.probe.rows<{ action: string; after: unknown }>("auditLogs");
      expect(audit).toHaveLength(before + 1);
      const entry = audit.at(-1);
      expect(entry?.action).toBe("student.export");
      expect(entry?.after).toMatchObject({ groups: data.groups, count: data.students.length, scope: "all" });
      const text = JSON.stringify(entry);
      const someDoc = data.students.find((s) => s.identity?.documentNumber)?.identity?.documentNumber;
      expect(someDoc).toBeTruthy();
      expect(text).not.toContain(someDoc);
    });
  });

  describe("content", () => {
    it("never sums currencies: one set of columns per currency", async () => {
      await start();
      const data = await exportAll(null);
      expect(data.currencies.length).toBeGreaterThan(1);
      for (const s of data.students)
        if (s.finance) {
          const codes = s.finance.map((f) => f.currency);
          expect(new Set(codes).size).toBe(codes.length);
        }
      const headers = studentColumns(data).map((c) => c.header);
      for (const { code } of data.currencies) expect(headers).toContain(`المتبقي (${code})`);
    });

    it("with multi-currency off shows only the branch currency", async () => {
      await start({ modules: ["core", "fees", "cash", "identity"] });
      const data = await exportAll(seed().scenarios.branches.riyadh);
      expect(data.currencies).toHaveLength(1);
    });

    it("the guardians sheet has every relationship of the exported students", async () => {
      await start();
      const data = await exportAll(seed().scenarios.branches.riyadh);
      const ids = new Set(data.students.map((s) => s.studentId));
      const links = seed().db.studentGuardians.filter((l) => ids.has(l.studentId));
      expect(data.guardians).toHaveLength(links.length);
      expect(data.guardians.filter((g) => g.isPayer)).toHaveLength(
        new Set(links.filter((l) => l.isPayer).map((l) => l.studentId)).size,
      );
    });

    it("the filtered scope uses the list's filters and search (all pages)", async () => {
      await start();
      const params = {
        branchId: seed().scenarios.branches.riyadh,
        academicYearId: seed().scenarios.currentYear,
        gender: "female" as const,
      };
      const list = await svc().students.list({ ...params, pageSize: 5 });
      const data = await svc().students.exportAll({ ...params, scope: "filtered", groups: ["basic"] });
      expect(data.students).toHaveLength(list.total);
      expect(data.students.every((s) => s.gender === "female")).toBe(true);
      expect(list.total).toBeGreaterThan(5);
    });

    /** Both sides read the same seed, so the money of a row must be the same. */
    it("the finance of each student is what the seed's charges and adjustments say", async () => {
      await start();
      const data = await exportAll(seed().scenarios.branches.riyadh);
      const db = seed().db;
      const year = seed().scenarios.currentYear;
      const withFees = data.students.filter((s): s is StudentExportRow => (s.finance?.length ?? 0) > 0);
      expect(withFees.length).toBeGreaterThan(0);
      for (const s of withFees) {
        const charges = db.charges.filter((c) => c.studentId === s.studentId && c.academicYearId === year && c.lifecycle === "active");
        const ids = new Set(charges.map((c) => c.id));
        const gross = charges.reduce((n, c) => n + c.amountMinor, 0);
        const discount = db.chargeAdjustments
          .filter((a) => ids.has(a.chargeId) && a.amountMinor < 0)
          .reduce((n, a) => n - a.amountMinor, 0);
        expect(s.finance!.reduce((n, f) => n + f.grossMinor, 0), s.studentNumber).toBe(gross);
        expect(s.finance!.reduce((n, f) => n + f.discountMinor, 0), s.studentNumber).toBe(discount);
      }
    });
  });
});

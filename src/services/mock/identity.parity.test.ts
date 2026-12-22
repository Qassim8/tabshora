/**
 * Student and guardian identity data (DEC-015): who may read and write it, the
 * document rules, the duplicate check, and the audit trail that never holds a
 * value. Runs on the mock and on the real server through the parity harness.
 * Photos, the completeness report and the export are in `identity.test.ts`
 * until the server has attachments and exports (B2-3c).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Id, RegisterFamilyInput, UpdateStudentIdentityInput } from "@/shared/schemas";
import { AppError } from "@/shared/errors";
import { parityTargets, type Parity } from "@/test/parity";

const codeOf = async (p: Promise<unknown>) => {
  const e = await p.catch((x: unknown) => x);
  expect(e).toBeInstanceOf(AppError);
  return (e as AppError).code;
};

const input = (over: Partial<UpdateStudentIdentityInput> = {}): UpdateStudentIdentityInput => ({
  nationality: "SA",
  documentType: "national_id",
  documentNumber: "1000000009",
  issueDate: "2022-01-10",
  expiryDate: null,
  issuePlace: "الرياض",
  placeOfBirth: "الرياض",
  motherFullName: "سارة أحمد الحربي",
  ...over,
});

describe.each(parityTargets)("identity data (%s)", (_kind, make) => {
  let h: Parity;
  const svc = () => h.services;
  const db = () => h.seed.db;
  const year = () => h.seed.scenarios.currentYear;

  /** One database per test, or one per describe for tests that only read (building one is the slow part). */
  const useHarness = (mode: "each" | "once") => {
    if (mode === "each") {
      beforeEach(async () => {
        h = await make();
        await h.as("owner");
      });
      afterEach(() => h.close());
    } else {
      beforeAll(async () => {
        h = await make();
      });
      beforeEach(() => h.as("owner"));
      afterAll(() => h.close());
    }
  };

  const rowOf = (studentId: Id) => {
    const row = db().studentIdentity.find((r) => r.studentId === studentId);
    if (!row) throw new Error("seed: no identity row");
    return row;
  };
  const branchOf = (studentId: Id) =>
    db().enrollments.find((e) => e.studentId === studentId && e.status === "active")?.branchId ?? null;

  describe("student identity", () => {
    useHarness("once");
    const sid = () => h.seed.scenarios.identity.complete;

    it("is returned only by getIdentity, to those holding student_identity", async () => {
      expect((await svc().students.getIdentity(sid()))?.documentNumber).toBe(rowOf(sid()).documentNumber);
      for (const who of ["teacher", "accountant"] as const) {
        await h.as(who);
        expect(await codeOf(svc().students.getIdentity(sid()))).toBe("forbidden");
      }
    });

    it("never travels in student or guardian reads for users without the permission", async () => {
      const row = rowOf(sid());
      const secrets = [row.documentNumber ?? "", row.motherFullName ?? ""];
      expect(secrets.every((s) => s.length > 3)).toBe(true);
      for (const who of ["teacher", "accountant"] as const) {
        await h.as(who);
        const json: string[] = [];
        const grab = async (p: Promise<unknown>) => {
          try {
            json.push(JSON.stringify(await p));
          } catch {
            // not visible at all: also fine
          }
        };
        await grab(svc().students.get(sid()));
        await grab(svc().students.list({ branchId: null, academicYearId: year(), pageSize: 200 }));
        for (const text of json) {
          for (const secret of secrets) expect(text).not.toContain(secret);
          expect(text).not.toContain("documentNumber");
        }
      }
    });

    it("branch manager can view but not update; other branches are out of reach", async () => {
      const branch = branchOf(sid());
      const manager = db().userRoles.filter((r) => r.userId === h.seed.users.branchManager);
      await h.as("branchManager");
      if (manager.some((r) => r.scopeId === branch)) {
        expect(await svc().students.getIdentity(sid())).not.toBeNull();
        expect(await codeOf(svc().students.updateIdentity(sid(), input()))).toBe("forbidden");
      } else {
        expect(await codeOf(svc().students.getIdentity(sid()))).toBe("forbidden");
      }
      await h.as("studentAffairs"); // Jeddah only
      const elsewhere = db().students.find((s) => branchOf(s.id) !== h.seed.scenarios.branches.jeddah);
      if (!elsewhere) throw new Error("seed");
      expect(await codeOf(svc().students.getIdentity(elsewhere.id))).toBe("forbidden");
    });

    it("warns about a document held by another student, within the caller's scope", async () => {
      const a = rowOf(sid());
      const other = db().students.find((s) => s.id !== sid() && !db().studentIdentity.some((r) => r.studentId === s.id));
      if (!other || !a.documentNumber || !a.documentType) throw new Error("seed");
      const doc = { nationality: a.nationality, documentType: a.documentType, documentNumber: a.documentNumber };
      const found = await svc().students.checkDocumentDuplicate({ ...doc, excludeStudentId: other.id });
      expect(found.matches.map((m) => m.id)).toEqual([sid()]);
      // The same student does not match themselves.
      expect((await svc().students.checkDocumentDuplicate({ ...doc, excludeStudentId: sid() })).matches).toEqual([]);
      // Spacing and case do not hide a duplicate.
      const loose = await svc().students.checkDocumentDuplicate({ ...doc, documentNumber: ` ${a.documentNumber.toLowerCase()} ` });
      expect(loose.matches).toHaveLength(1);
    });

    it("only counts duplicates held outside the caller's branch", async () => {
      const a = db().studentIdentity.find(
        (r) => r.documentNumber !== null && branchOf(r.studentId) === h.seed.scenarios.branches.riyadh,
      );
      if (!a) throw new Error("seed: no Riyadh identity row");
      await h.as("studentAffairs"); // Jeddah only
      const res = await svc().students.checkDocumentDuplicate({
        nationality: a.nationality,
        documentType: a.documentType,
        documentNumber: a.documentNumber,
      });
      expect(res.matches).toEqual([]);
      expect(res.hiddenCount).toBeGreaterThanOrEqual(1);
    });
  });

  describe("student identity: writes", () => {
    useHarness("each");
    const sid = () => h.seed.scenarios.identity.complete;

    it("rejects a wrong Saudi number and stores the normalised one", async () => {
      expect(await codeOf(svc().students.updateIdentity(sid(), input({ documentNumber: "3000000009" })))).toBe("validation");
      expect(await codeOf(svc().students.updateIdentity(sid(), input({ documentNumber: "123" })))).toBe("validation");
      const saved = await svc().students.updateIdentity(sid(), input({ documentNumber: "١٠٠٠ ٠٠٠٠ ٠٩" }));
      expect(saved.documentNumber).toBe("1000000009");
    });

    it("applies the holder's country rules to other nationalities", async () => {
      // A Sudanese passport follows the generic rule, not the Saudi one.
      const saved = await svc().students.updateIdentity(
        sid(),
        input({ nationality: "SD", documentType: "passport", documentNumber: "p123456" }),
      );
      expect(saved.documentNumber).toBe("P123456");
    });

    it("audits that identity changed without storing the values", async () => {
      const before = (await h.probe.rows("auditLogs")).length;
      await svc().students.updateIdentity(sid(), input({ documentNumber: "1000000009", motherFullName: "اسم جديد للأم" }));
      const added = (await h.probe.rows<{ action: string }>("auditLogs")).slice(before);
      expect(added.map((l) => l.action)).toEqual(["student.identity.update"]);
      const text = JSON.stringify(added);
      expect(text).not.toContain("1000000009");
      expect(text).not.toContain("اسم جديد للأم");
      expect(text).toContain("motherFullName");
    });

    it("registers a student with identity only for those who may update it", async () => {
      const section = db().sections.find((s) => s.academicYearId === year() && s.archivedAt === null && s.gender !== "boys");
      if (!section) throw new Error("seed");
      const request = (phone: string): RegisterFamilyInput => ({
        idempotencyKey: crypto.randomUUID(),
        guardian: {
          mode: "new",
          confirmDuplicatePhone: false,
          data: { fullName: "محمد سعد الحربي", phone, altPhone: null, email: null, address: null, preferredContact: "whatsapp" },
        },
        relation: "father",
        children: [
          {
            student: {
              firstName: "ليان",
              fatherName: "محمد",
              grandfatherName: null,
              familyName: "الحربي",
              gender: "female",
              birthDate: "2020-03-14",
              phone: null,
              photoAttachmentId: null,
              notes: null,
            },
            placement: { academicYearId: year(), sectionId: section.id, startDate: "2026-09-01" },
            sensitive: null,
            identity: input(),
            confirmDuplicateStudent: false,
          },
        ],
        fees: null,
      });
      const res = await svc().students.registerFamily(request("0509990001"));
      const id = res.students[0]?.id ?? "";
      expect((await h.probe.rows<{ documentNumber: string }>("studentIdentity", { studentId: id }))[0]?.documentNumber).toBe("1000000009");
      // The accountant holds no identity right: refused whole.
      await h.as("accountant");
      expect(await codeOf(svc().students.registerFamily(request("0509990002")))).toBe("forbidden");
    });
  });

  describe("guardian identity", () => {
    useHarness("each");
    const gid = () => h.seed.scenarios.guardianWithThreeChildren;
    const doc = { nationality: "SA" as const, documentType: "national_id" as const, documentNumber: "1000000009" };

    it("is saved by those who may update identity and hidden from everyone else", async () => {
      await svc().guardians.update(gid(), doc);
      expect((await svc().guardians.get(gid())).guardian.documentNumber).toBe("1000000009");
      await h.as("accountant");
      const json: string[] = [];
      for (const p of [svc().guardians.get(gid()), svc().guardians.list({})]) {
        try {
          json.push(JSON.stringify(await p));
        } catch {
          // no access at all: fine
        }
      }
      for (const text of json) {
        expect(text).not.toContain("1000000009");
        expect(text).not.toContain("documentNumber");
      }
    });

    it("cannot be written without student_identity:update", async () => {
      await h.as("accountant");
      expect(await codeOf(svc().guardians.update(gid(), { documentNumber: "1000000009" }))).toMatch(/forbidden|not_found/);
      const row = (await h.probe.rows<{ documentNumber: string | null }>("guardians", { id: gid() }))[0];
      expect(row?.documentNumber ?? null).toBeNull();
    });

    it("keeps the number out of the audit log", async () => {
      const before = (await h.probe.rows("auditLogs")).length;
      await svc().guardians.update(gid(), doc);
      const text = JSON.stringify((await h.probe.rows("auditLogs")).slice(before));
      expect(text).not.toContain("1000000009");
      expect(text).toContain("guardian.identity.update");
    });

    it("rejects a malformed guardian ID", async () => {
      expect(await codeOf(svc().guardians.update(gid(), { ...doc, documentNumber: "55" }))).toBe("validation");
    });
  });
});

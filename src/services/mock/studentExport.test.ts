/** The workbook layout of the students export; the service is tested in studentExport.parity.test.ts. */
import { describe, expect, it } from "vitest";
import type { StudentExport } from "@/shared/schemas";
import { buildWorkbook } from "@/lib/excel";
import { studentsWorkbook } from "@/features/students/export/studentsWorkbook";

describe("students export: workbook", () => {
  it("phones and document numbers are text cells; dates are dates", () => {
    const data = sample();
    const [students] = studentsWorkbook(data, "كل الطلاب");
    if (!students) throw new Error("no sheet");
    const col = (h: string) => students.headers.indexOf(h);
    const row = students.rows[0] ?? [];
    expect(row[col("هاتف ولي الأمر")]).toEqual({
      value: "+966501234567",
      numFmt: "@",
    });
    expect(row[col("رقم الوثيقة")]).toEqual({
      value: "0012345678",
      numFmt: "@",
    });
    expect(row[col("تاريخ الميلاد")]?.value).toBeInstanceOf(Date);
  });

  it("handles 2000 students in one workbook", async () => {
    const base = sample();
    const one = base.students[0];
    if (!one) throw new Error("no row");
    const data: StudentExport = {
      ...base,
      students: Array.from({ length: 2000 }, (_, i) => ({
        ...one,
        studentId: `id-${i}`,
        studentNumber: `S-${String(i).padStart(5, "0")}`,
      })),
    };
    const started = performance.now();
    const sheets = studentsWorkbook(data, "كل الطلاب");
    const buffer = await buildWorkbook(sheets);
    expect(sheets[0]?.rows).toHaveLength(2000);
    expect(buffer.byteLength).toBeGreaterThan(0);
    expect(performance.now() - started).toBeLessThan(15_000);
  }, 30_000);
});

/** A hand-made export (no service) for layout checks. */
function sample(): StudentExport {
  return {
    meta: {
      schoolName: "مدرسة",
      branchName: "الرياض",
      yearName: "2026/2027",
      generatedAt: "2026-12-04T06:00:00.000Z",
      generatedLocal: "2026-12-04 09:00",
      userName: "مستخدم",
    },
    groups: ["basic", "enrollment", "guardians", "identity", "finance"],
    currencies: [{ code: "SAR", decimals: 2 }],
    students: [
      {
        studentId: "s1",
        studentNumber: "S-00001",
        firstName: "ليان",
        fatherName: "محمد",
        grandfatherName: null,
        familyName: "الحربي",
        fullName: "ليان محمد الحربي",
        gender: "female",
        birthDate: "2015-03-01",
        phone: null,
        status: "active",
        branchName: "الرياض",
        stageName: "الابتدائية",
        gradeName: "الثالث",
        sectionName: "أ",
        enrollmentDate: "2026-08-30",
        payerName: "محمد الحربي",
        payerRelation: "father",
        payerPhone: "+966501234567",
        payerNumber: "P-00001",
        identity: {
          nationality: "SA",
          documentType: "national_id",
          documentNumber: "0012345678",
          issueDate: null,
          expiryDate: null,
          issuePlace: null,
          placeOfBirth: null,
          motherFullName: null,
        },
        finance: [
          {
            currency: "SAR",
            grossMinor: 1000000,
            discountMinor: 0,
            paidMinor: 400000,
            remainingMinor: 600000,
            overdueMinor: 0,
          },
        ],
        standing: "remaining",
        sensitive: null,
      },
    ],
    guardians: [],
  };
}

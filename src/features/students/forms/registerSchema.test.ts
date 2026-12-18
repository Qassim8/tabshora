import { describe, expect, it } from "vitest";
import { AppError } from "@/shared/errors";
import { stepOfSaveError } from "./registerSchema";

describe("stepOfSaveError (DEC-028)", () => {
  it("sends a fees failure to the fees step", () => {
    const e = new AppError("validation", "راجع مواعيد الدفع", {
      step: "fees",
    });
    expect(stepOfSaveError(e)).toEqual({
      step: 2,
      message: "راجع مواعيد الدفع",
    });
  });

  it("sends guardian problems to the first step", () => {
    expect(
      stepOfSaveError(
        new AppError("conflict", "يوجد ولي أمر مسجل بنفس رقم الهاتف", {
          guardianId: "g1",
        }),
      ).step,
    ).toBe(0);
    expect(
      stepOfSaveError(
        new AppError("validation", "بيانات التسجيل غير صالحة", [
          { path: ["guardians", 0, "phone"], message: "x" },
        ]),
      ).step,
    ).toBe(0);
  });

  it("sends the student and class to the second step", () => {
    expect(
      stepOfSaveError(
        new AppError("conflict", "يوجد طالب بالاسم وتاريخ الميلاد نفسيهما"),
      ).step,
    ).toBe(1);
    expect(stepOfSaveError(new Error("الشعبة ممتلئة")).step).toBe(1);
  });
});

import { z } from "zod";
import { CurrencyCode, Id, IsoDate, MinorAmount } from "./common";
import {
  CreateEnrollmentInput,
  CreateStudentInput,
  GuardianRelation,
  RegisterGuardianInput,
  Student,
} from "./students";
import { UpdateStudentSensitiveInput } from "./students";
import { UpdateStudentIdentityInput } from "./identity";
import { DefaultSchedule, SiblingOrderBy } from "./school";
import { DiscountPreset, ScheduleLine } from "./fees";

/**
 * Registering a family (DEC-042): the guardian and one or
 * more children in one operation, their fees with the sibling discount worked
 * out over the whole family, and the family's payment dates. All of it or
 * nothing; the same `idempotencyKey` returns the first result (a double tap or
 * a retry after a lost answer registers nobody twice).
 */

export const FamilyChildInput = z.object({
  student: CreateStudentInput,
  placement: CreateEnrollmentInput.omit({ studentId: true }),
  /** Needs `student_sensitive:update`. */
  sensitive: UpdateStudentSensitiveInput.nullable().default(null),
  /** Needs `student_identity:update`. */
  identity: UpdateStudentIdentityInput.nullable().default(null),
  /** The user saw a student with the same name and birth date and went on. */
  confirmDuplicateStudent: z.boolean().default(false),
});
export type FamilyChildInput = z.input<typeof FamilyChildInput>;

export const FamilyFeesChildInput = z.object({
  items: z.array(
    z.object({
      feeItemId: Id,
      amountMinor: MinorAmount.positive("المبلغ أكبر من صفر"),
    }),
  ),
  /**
   * Apply the sibling discounts this child qualifies for, ranked over all the
   * guardian's children this year (the ones registered before and these).
   * Needs the right to grant discounts.
   */
  applySiblingDiscount: z.boolean().default(false),
});

export const FamilyFeesInput = z.object({
  /** One entry per child, in the same order as `children`. */
  children: z.array(FamilyFeesChildInput),
  /** As in StudentFeesInput: default | redistribute | keep, or the lines as edited. */
  schedule: z.enum(["default", "redistribute", "keep"]).default("default"),
  scheduleLines: z.array(ScheduleLine).nullable().default(null),
});
export type FamilyFeesInput = z.input<typeof FamilyFeesInput>;

export const RegisterFamilyInput = z
  .object({
    idempotencyKey: Id,
    guardian: RegisterGuardianInput.shape.guardian,
    /** The guardian's relation to every child in this registration. */
    relation: GuardianRelation,
    /**
     * Another guardian of the same children (the mother, an uncle), optional
     * (DEC-053). Linked to each child; never the payer nor the first contact.
     */
    otherGuardian: z
      .object({
        guardian: RegisterGuardianInput.shape.guardian,
        relation: GuardianRelation,
      })
      .nullable()
      .default(null),
    /** 1 to 5 in the screen; the service sets no limit of its own. */
    children: z.array(FamilyChildInput).min(1, "أضف ابناً واحداً على الأقل"),
    fees: FamilyFeesInput.nullable().default(null),
  })
  .refine((v) => v.fees === null || v.fees.children.length === v.children.length, {
    path: ["fees"],
    message: "رسوم كل ابن مطلوبة: عدد الرسوم يطابق عدد الأبناء",
  });
export type RegisterFamilyInput = z.input<typeof RegisterFamilyInput>;

export const RegisterFamilyResult = z.object({
  guardianId: Id,
  /** null when no fees were saved with the registration. */
  familyAccountId: Id.nullable(),
  students: z.array(Student).min(1),
  /** true: this key was already used and nothing new was written. */
  replayed: z.boolean(),
});
export type RegisterFamilyResult = z.infer<typeof RegisterFamilyResult>;

/** What the fees step needs before anything is saved. */
export const FamilyFeesParams = z.object({
  /** null = a new guardian: no earlier children. */
  guardianId: Id.nullable(),
  children: z.array(
    z.object({ sectionId: Id, birthDate: IsoDate.nullable() }),
  ),
});
export type FamilyFeesParams = z.infer<typeof FamilyFeesParams>;

export const FamilyFeesDraft = z.object({
  academicYearId: Id,
  currency: CurrencyCode,
  /** In the order of the request. */
  children: z.array(
    z.object({
      sectionId: Id,
      items: z.array(
        z.object({
          feeItemId: Id,
          name: z.string(),
          kind: z.string(),
          priceMinor: z.int().nullable(),
        }),
      ),
      /** 1 = the first child of the family under the policy's order. */
      siblingOrder: z.int(),
      /** Sibling presets this child qualifies for (nothing is applied by itself). */
      suggestedPresetIds: z.array(Id),
    }),
  ),
  /** The guardian's children registered before, ranked with the new ones. */
  earlierChildren: z.array(
    z.object({
      studentId: Id,
      fullName: z.string(),
      siblingOrder: z.int(),
      /** Qualifies now for a sibling preset it does not have (the age order moved it). */
      newlyEligiblePresetIds: z.array(Id),
    }),
  ),
  presets: z.array(DiscountPreset),
  siblingOrderBy: SiblingOrderBy,
  defaultSchedule: DefaultSchedule,
  hasSchedule: z.boolean(),
  /** The payer's dates and totals for the year before this registration. */
  familySchedule: z
    .object({
      lines: z.array(ScheduleLine),
      netMinor: z.int(),
      paidMinor: z.int(),
    })
    .nullable(),
  today: IsoDate,
  scheduleStart: IsoDate,
  familyAccountId: Id.nullable(),
  guardianName: z.string().nullable(),
  canGrantDiscount: z.boolean(),
});
export type FamilyFeesDraft = z.infer<typeof FamilyFeesDraft>;

import { z } from "zod";
import { normalizePhone } from "@/shared/phone";
import type { UserInput, UserListItem } from "@/shared/schemas";
import {
  isAssignableRole,
  roleAlwaysSchoolWide,
  scopeProblem,
} from "@/shared/userRules";

export const UserFormSchema = z
  .object({
    fullName: z.string().trim().min(2, "اكتب الاسم (حرفان على الأقل)").max(80),
    email: z.email("اكتب بريداً إلكترونياً صحيحاً"),
    phone: z.string().trim().max(30),
    roleKey: z.string().min(1, "اختر دوراً من القائمة"),
    allBranches: z.boolean(),
    branchIds: z.array(z.string()),
  })
  .superRefine((v, ctx) => {
    if (v.phone !== "" && normalizePhone(v.phone) === null)
      ctx.addIssue({
        code: "custom",
        path: ["phone"],
        message: "رقم الهاتف غير صالح",
      });
    const why = scopeProblem(v.roleKey, v);
    if (why)
      ctx.addIssue({
        code: "custom",
        path: [roleAlwaysSchoolWide(v.roleKey) ? "roleKey" : "branchIds"],
        message: why,
      });
  });
export type UserFormValues = z.input<typeof UserFormSchema>;
export type UserFormOutput = z.output<typeof UserFormSchema>;

export function userFormDefaults(u: UserListItem | null): UserFormValues {
  return {
    fullName: u?.user.fullName ?? "",
    email: u?.user.email ?? "",
    phone: u?.user.phone ?? "",
    roleKey: u?.roleKey ?? "",
    allBranches: u?.allBranches ?? false,
    branchIds: u?.branchIds ?? [],
  };
}

export function toUserInput(v: UserFormOutput, countryCode?: string): UserInput {
  const owner = roleAlwaysSchoolWide(v.roleKey);
  return {
    fullName: v.fullName,
    email: v.email.trim(),
    phone: v.phone === "" ? null : normalizePhone(v.phone, countryCode),
    roleKey: isAssignableRole(v.roleKey) ? v.roleKey : "accountant",
    allBranches: owner || v.allBranches,
    branchIds: owner || v.allBranches ? [] : v.branchIds,
  };
}

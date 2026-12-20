import { z } from "zod";
import { passwordProblem } from "@/shared/password";
import { ChangePasswordInput } from "@/shared/schemas";

/** The change form: the API's input plus a typed-twice check. */
export const ChangePasswordFormSchema = ChangePasswordInput.extend({
  confirm: z.string().min(1, "أعد كتابة كلمة المرور الجديدة"),
}).superRefine((v, ctx) => {
  const why = passwordProblem(v.newPassword);
  if (why) ctx.addIssue({ code: "custom", path: ["newPassword"], message: why });
  else if (v.newPassword === v.currentPassword)
    ctx.addIssue({
      code: "custom",
      path: ["newPassword"],
      message: "اختر كلمة مرور مختلفة عن الحالية",
    });
  if (v.confirm !== "" && v.confirm !== v.newPassword)
    ctx.addIssue({
      code: "custom",
      path: ["confirm"],
      message: "كلمتا المرور غير متطابقتين",
    });
});
export type ChangePasswordFormValues = z.input<typeof ChangePasswordFormSchema>;

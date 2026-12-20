import { toast } from "sonner";
import { ChangePasswordForm } from "@/features/users/components/ChangePasswordForm";

/**
 * Shown instead of the app while the account still has a temporary password
 * (03-auth-security §3): nothing else is open until a new one is chosen.
 */
export function ChangePasswordScreen() {
  return (
    <main className="grid min-h-dvh place-items-center bg-background p-6 sm:p-10">
      <div className="grid w-full max-w-sm gap-6">
        <img src="/logo.png" alt="طبشورة" className="h-14 w-auto justify-self-start" />
        <div className="grid gap-1">
          <h1 className="text-h2 font-semibold">اختر كلمة مرور جديدة</h1>
          <p className="text-body text-muted-foreground">
            كلمة المرور التي استلمتها مؤقتة. اكتبها مرة، ثم اختر كلمة لا يعرفها
            غيرك.
          </p>
        </div>
        <ChangePasswordForm
          currentLabel="كلمة المرور المؤقتة"
          onDone={() => toast.success("تم حفظ كلمة المرور الجديدة")}
        />
      </div>
    </main>
  );
}

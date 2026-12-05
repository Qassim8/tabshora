import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useNavigate } from "react-router";
import { z } from "zod";
import { dataSource } from "@/services";
import { Form, FormRootError } from "@/components/ui/form";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";

const LoginInput = z.object({
  email: z.email("اكتب بريداً إلكترونياً صحيحاً"),
  password: z.string().min(1, "اكتب كلمة المرور"),
});
type LoginInput = z.infer<typeof LoginInput>;

const isMock = dataSource === "mock";

/**
 * Sign-in screen. Visual only for now: in mock mode it opens the app (the
 * acting user is picked from the account menu); real sign-in comes with the API.
 */
export default function Login() {
  const navigate = useNavigate();
  const form = useForm<LoginInput>({
    resolver: zodResolver(LoginInput),
    defaultValues: { email: "", password: "" },
  });

  const onSubmit = () => {
    if (isMock) {
      navigate("/", { replace: true });
      return;
    }
    throw new Error("تسجيل الدخول عبر الخادم غير متاح بعد في هذه النسخة.");
  };

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_minmax(0,28rem)]">
      <aside className="relative hidden overflow-hidden bg-context p-12 text-context-foreground lg:grid lg:content-end">
        <div className="grid max-w-md gap-3">
          <p className="text-h1 leading-tight font-semibold">
            مدرسة واحدة، فروعها في مكان واحد.
          </p>
          <p className="text-lead text-context-foreground/75">
            الطلاب والرسوم والحضور والرواتب لكل فرع، بعملته وتقويمه، مع سجل لكل
            تعديل.
          </p>
        </div>
      </aside>

      <main className="grid place-items-center bg-background p-6 sm:p-10">
        <div className="grid w-full max-w-sm gap-8">
          <img
            src="/logo.png"
            alt="طبشورة"
            className="h-14 w-auto justify-self-start"
          />
          <div className="grid gap-1">
            <h1 className="text-h2 font-semibold">تسجيل الدخول</h1>
            <p className="text-body text-muted-foreground">
              ادخل بحسابك في المدرسة.
            </p>
          </div>

          <Form form={form} onSubmit={onSubmit} trackUnsaved={false}>
            <FormField
              control={form.control}
              name="email"
              label="البريد الإلكتروني"
              required
              render={({ field, a11y }) => (
                <Input
                  {...field}
                  {...a11y}
                  type="email"
                  dir="ltr"
                  autoComplete="username"
                  className="text-end"
                />
              )}
            />
            <FormField
              control={form.control}
              name="password"
              label="كلمة المرور"
              required
              render={({ field, a11y }) => (
                <Input
                  {...field}
                  {...a11y}
                  type="password"
                  dir="ltr"
                  autoComplete="current-password"
                  className="text-end"
                />
              )}
            />
            <FormRootError />
            <SubmitButton writes={false} size="lg" className="w-full">
              دخول
            </SubmitButton>
          </Form>

          {isMock && (
            <p className="rounded-md border border-dashed border-warning/40 bg-warning-subtle px-3 py-2 text-small text-warning">
              وضع البيانات التجريبية: أي بريد وكلمة مرور تفتح النظام، واختر
              المستخدم التجريبي من قائمة الحساب أعلى الصفحة.
            </p>
          )}
        </div>
      </main>
    </div>
  );
}

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useNavigate } from "react-router";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { dataSource } from "@/services";
import { Button } from "@/components/ui/button";
import { useDemoUsers, useLogin } from "@/hooks/queries";
import { useAppContext } from "@/stores/appContext";
import { DEMO_ACCOUNT_ROLES } from "@/shared/login";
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
 * Sign-in screen. In demo mode the email picks the account (one of the demo
 * users) and any password opens it; the buttons under the form fill the email
 * of one account per role. Real sign-in comes with the API.
 */
export default function Login() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const setCurrentUser = useAppContext((s) => s.setCurrentUser);
  const login = useLogin();
  const demo = useDemoUsers(isMock);
  const form = useForm<LoginInput>({
    resolver: zodResolver(LoginInput),
    defaultValues: { email: "", password: "" },
  });

  const onSubmit = async (v: LoginInput) => {
    // Mock: the email picks the account. API: the server checked the
    // password and set the session cookies; either way the answer is the user.
    const { userId } = await login.mutateAsync(v);
    // The previous user's cached data must not leak into the next session.
    qc.clear();
    setCurrentUser(userId);
    navigate("/", { replace: true });
  };

  const accounts = DEMO_ACCOUNT_ROLES.flatMap((r) => {
    const u = demo.data?.find((d) => d.roleKeys.includes(r.key));
    return u ? [{ ...r, user: u }] : [];
  });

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
            <section
              aria-label="حسابات العرض"
              className="grid gap-3 rounded-lg border border-dashed border-warning/40 bg-warning-subtle p-3"
            >
              <p className="text-small text-warning">
                النسخة التجريبية: أي كلمة مرور تفتح الحساب، والبريد هو الذي يحدد
                من أنت. اضغط حساباً لتعبئة بريده.
              </p>
              <div className="grid gap-2 min-[420px]:grid-cols-2">
                {accounts.map((a) => (
                  <Button
                    key={a.key}
                    type="button"
                    variant="outline"
                    size="md"
                    className="h-auto justify-start py-2 text-start"
                    onClick={() => {
                      form.setValue("email", a.user.email, {
                        shouldValidate: true,
                        shouldDirty: true,
                      });
                      form.clearErrors("root");
                    }}
                  >
                    <span className="grid">
                      <span className="font-semibold">{a.label}</span>
                      <span className="text-caption font-normal text-muted-foreground">
                        {a.user.fullName}
                      </span>
                    </span>
                  </Button>
                ))}
              </div>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}

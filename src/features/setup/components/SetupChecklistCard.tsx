import { Link } from "react-router";
import { ArrowLeftIcon, CheckIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { can } from "@/shared/permissions";
import { canHelpSetup, setupProgress, stepsInWords } from "@/app/setupSteps";
import { useGrants } from "@/auth/usePermission";
import { useMe, useSetupFacts } from "@/hooks/queries";
import { useEnabledModules } from "@/hooks/useModule";
import { cn } from "@/lib/utils";
import { useUiStore } from "@/stores/ui";

/**
 * "تجهيز المدرسة": the first thing on the dashboard until the school is ready
 * for its first student. Steps come from the registry (app/setupSteps.ts), so
 * later modules add theirs without touching this card.
 */
export function SetupChecklistCard() {
  const facts = useSetupFacts();
  const me = useMe();
  const grants = useGrants();
  const { enabled, ready } = useEnabledModules();
  const userId = me.data?.user.id ?? null;
  const hidden = useUiStore((s) =>
    userId !== null ? s.setupHiddenFor.includes(userId) : true,
  );
  const hide = useUiStore((s) => s.hideSetup);

  if (!facts.data || !ready || userId === null || hidden) return null;
  const progress = setupProgress(facts.data, grants, enabled);
  if (progress.items.length === 0) return null;

  // Nothing left that this user may do: the card is not for them.
  if (!progress.complete && !canHelpSetup(progress)) return null;

  // Finished: say so once, until the first student is registered.
  if (progress.complete) {
    if (facts.data.students > 0 || !can(grants, "create", "students"))
      return null;
    return (
      <section
        aria-labelledby="setup-done"
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-success/30 bg-success-subtle p-4"
      >
        <div className="grid gap-1">
          <h2 id="setup-done" className="font-semibold">
            مدرستك جاهزة لتسجيل الطلاب
          </h2>
          <p className="text-small text-muted-foreground">
            اكتملت خطوات التجهيز. سجّل أول طالب لتبدأ العمل.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link to="/students?register=1">تسجيل أول طالب</Link>
          </Button>
          <Button variant="ghost" onClick={() => hide(userId)}>
            إخفاء
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-labelledby="setup-title"
      className="grid gap-4 rounded-xl border bg-card p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <h2 id="setup-title" className="text-lead font-semibold">
            تجهيز المدرسة
          </h2>
          <p className="text-small text-muted-foreground">
            مرحباً بك. {stepsInWords(progress.total)} وتصبح مدرستك جاهزة لتسجيل
            الطلاب.
          </p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => hide(userId)}
          aria-label="إخفاء بطاقة التجهيز"
        >
          <XIcon />
          إخفاء
        </Button>
      </div>

      <div className="grid gap-1.5">
        <div
          role="progressbar"
          aria-label="تقدم تجهيز المدرسة"
          aria-valuemin={0}
          aria-valuemax={progress.total}
          aria-valuenow={progress.done}
          aria-valuetext={`${progress.done} من ${progress.total}`}
          className="h-2 overflow-hidden rounded-full bg-muted"
        >
          <div
            className="h-full rounded-full bg-primary transition-[width]"
            style={{ width: `${progress.percent}%` }}
          />
        </div>
        <p className="text-caption text-muted-foreground">
          أُنجز <span className="tabular">{progress.done}</span> من{" "}
          <span className="tabular">{progress.total}</span>
        </p>
      </div>

      <ol className="grid gap-2">
        {progress.items.map(({ step, state, canDo }, i) => (
          <li
            key={step.id}
            aria-current={state === "next" ? "step" : undefined}
            className={cn(
              "flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border px-3 py-2.5",
              state === "next" && "border-primary/40 bg-primary/5",
              state === "done" && "bg-muted/40",
            )}
          >
            <div className="flex min-w-0 items-start gap-3">
              <span
                aria-hidden
                className={cn(
                  "tabular mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border text-caption",
                  state === "done" && "border-success bg-success text-white",
                  state === "next" &&
                    "border-primary bg-primary text-primary-foreground",
                )}
              >
                {state === "done" ? <CheckIcon className="size-3.5" /> : i + 1}
              </span>
              <div className="grid min-w-0 gap-0.5">
                <p
                  className={cn(
                    "font-medium",
                    state === "done" && "text-muted-foreground line-through",
                  )}
                >
                  {step.title}
                  {state === "done" && <span className="sr-only"> (تم)</span>}
                </p>
                {state !== "done" && (
                  <p className="text-small text-muted-foreground">
                    {canDo
                      ? step.description
                      : "يتولاها مالك المدرسة أو من لديه الصلاحية."}
                  </p>
                )}
              </div>
            </div>
            {state !== "done" && canDo && (
              <Button
                asChild
                size="sm"
                variant={state === "next" ? "primary" : "outline"}
              >
                <Link to={step.href}>
                  {state === "next" ? "ابدأ الآن" : "فتح"}
                  <ArrowLeftIcon className="ltr:rotate-180" />
                </Link>
              </Button>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

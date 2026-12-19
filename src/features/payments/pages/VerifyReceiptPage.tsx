import { useParams } from "react-router";
import { BadgeCheckIcon, SearchXIcon, XOctagonIcon } from "lucide-react";
import { MoneyText } from "@/components/ui/money-text";
import { Skeleton } from "@/components/ui/skeleton";
import { useReceiptVerification } from "@/hooks/queries";
import { cn } from "@/lib/utils";
import { formatDateAr } from "@/shared/dates";
import { AppError } from "@/shared/errors";

/**
 * /r/:token — what the receipt's QR opens, for anyone, without signing in
 * and outside the app's shell. Only what proves the receipt: valid or
 * cancelled, school, number, date, amount and the payer's first name. No
 * phone, children or balances. The real server serves this as a public,
 * rate-limited route; in the mock it works within the same browser session.
 */
export default function VerifyReceiptPage() {
  const { token = "" } = useParams();
  const check = useReceiptVerification(token);

  return (
    <main className="grid min-h-dvh place-items-center bg-muted/40 p-4">
      <div className="grid w-full max-w-md gap-5 rounded-2xl border bg-card p-6 shadow-sm">
        {check.isPending ? (
          <div className="grid gap-3" aria-busy>
            <Skeleton className="h-10 w-2/3" />
            <Skeleton className="h-24" />
          </div>
        ) : check.isError ? (
          <Result
            tone="muted"
            icon={<SearchXIcon className="size-10" aria-hidden />}
            title={
              check.error instanceof AppError && check.error.code === "not_found"
                ? "لم يُعثر على هذا الإيصال"
                : "تعذّر التحقق الآن"
            }
            text={
              check.error instanceof AppError && check.error.code === "not_found"
                ? "تأكد من مسح الرمز المطبوع على الإيصال نفسه، أو تواصل مع المدرسة."
                : "أعد المحاولة بعد قليل."
            }
          />
        ) : (
          <>
            {check.data.status === "cancelled" ? (
              <Result
                tone="danger"
                icon={<XOctagonIcon className="size-10" aria-hidden />}
                title="إيصال ملغى"
                text="ألغت المدرسة هذا الإيصال؛ لا يُعتدّ به دليلاً على الدفع."
              />
            ) : (
              <Result
                tone="success"
                icon={<BadgeCheckIcon className="size-10" aria-hidden />}
                title="إيصال صحيح"
                text={
                  check.data.status === "refunded"
                    ? "صادر من المدرسة، وقد أُعيد مبلغه."
                    : "صادر من المدرسة ومسجّل لديها."
                }
              />
            )}
            <dl className="grid gap-3 rounded-xl bg-muted/60 p-4">
              <Row label="المدرسة" value={check.data.schoolName} />
              <Row
                label="رقم الإيصال"
                value={<bdi className="tabular">{check.data.number}</bdi>}
              />
              <Row label="التاريخ" value={formatDateAr(check.data.receivedOn)} />
              <Row
                label="المبلغ"
                value={<MoneyText value={check.data.amount} className="text-lead font-bold" />}
              />
              <Row label="ولي الأمر" value={check.data.payerFirstName} />
            </dl>
          </>
        )}
      </div>
    </main>
  );
}

function Result({
  tone,
  icon,
  title,
  text,
}: {
  tone: "success" | "danger" | "muted";
  icon: React.ReactNode;
  title: string;
  text: string;
}) {
  return (
    <div className="grid justify-items-center gap-2 text-center" role="status">
      <span
        className={cn(
          tone === "success" && "text-success",
          tone === "danger" && "text-destructive",
          tone === "muted" && "text-muted-foreground",
        )}
      >
        {icon}
      </span>
      <h1 className="text-title font-bold">{title}</h1>
      <p className="text-muted-foreground">{text}</p>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-small text-muted-foreground">{label}</dt>
      <dd className="text-end font-medium">{value}</dd>
    </div>
  );
}

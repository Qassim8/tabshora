import { useSearchParams } from "react-router";
import { MessageCircleIcon } from "lucide-react";
import { toast } from "sonner";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { MoneyText } from "@/components/ui/money-text";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { PhoneText } from "@/components/ui/phone-text";
import { QueryState } from "@/components/ui/query-state";
import { EmptyState } from "@/components/ui/states";
import { cn } from "@/lib/utils";
import {
  useMonthCollection,
  useRecordReminder,
  useSchoolSettings,
} from "@/hooks/queries";
import { formatDateAr, relativeTimeAr } from "@/shared/dates";
import { monthReminderMessage } from "@/shared/messages";
import {
  MONTH_FILTER_LABELS,
  matchesMonthFilter,
  monthFilterCounts,
} from "@/shared/monthCollection";
import { money } from "@/shared/money";
import { whatsappUrl } from "@/shared/phone";
import {
  DEFAULT_MESSAGE_TEMPLATES,
  MonthCollectionFilter,
  type MonthCollectionRow,
} from "@/shared/schemas";

const FILTERS: readonly MonthCollectionFilter[] = ["month", "late", "all"];

/**
 * «تحصيل الشهر» (DEC-032): who to ask for money this month. Late payers
 * first (the longest overdue on top), then those with a payment date before
 * the month ends. One tap opens WhatsApp with the ready message and writes
 * «آخر تذكير» to the operations log.
 */
export default function MonthCollectionPage() {
  const [params, setParams] = useSearchParams();
  const parsed = MonthCollectionFilter.safeParse(params.get("filter"));
  const filter: MonthCollectionFilter = parsed.success ? parsed.data : "all";
  const query = useMonthCollection();
  const school = useSchoolSettings().data;

  const choose = (f: MonthCollectionFilter) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (f === "all") next.delete("filter");
        else next.set("filter", f);
        return next;
      },
      { replace: true },
    );

  return (
    <PageContainer>
      <PageHeader
        title="تحصيل الشهر"
        description="من عليه متأخرات أو موعد دفع هذا الشهر، والأقدم تأخراً أولاً."
        actions={
          <Button asChild variant="outline">
            <Link to="/families">تحصيل الرسوم</Link>
          </Button>
        }
      />
      <QueryState query={query}>
        {(data) => {
          const counts = monthFilterCounts(data.rows);
          const rows = data.rows.filter((r) => matchesMonthFilter(r, filter));
          return (
            <div className="grid gap-3">
              <div
                role="group"
                aria-label="عرض الشهر"
                className="flex min-w-0 flex-wrap gap-2"
              >
                {FILTERS.map((f) => (
                  <button
                    key={f}
                    type="button"
                    aria-pressed={filter === f}
                    onClick={() => choose(f)}
                    className={cn(
                      "inline-flex h-11 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none sm:h-9",
                      filter === f
                        ? "border-primary bg-primary text-primary-foreground"
                        : "bg-card hover:bg-accent",
                    )}
                  >
                    {MONTH_FILTER_LABELS[f]}
                    <span
                      className={cn(
                        "tabular rounded-full px-2 text-xs",
                        filter === f ? "bg-primary-foreground/20" : "bg-muted",
                      )}
                    >
                      {counts[f]}
                    </span>
                  </button>
                ))}
              </div>
              {rows.length === 0 ? (
                <EmptyState
                  title={
                    filter === "late"
                      ? "لا أحد متأخر"
                      : filter === "month"
                        ? "لا مواعيد دفع متبقية هذا الشهر"
                        : "لا أحد عليه مبلغ الآن"
                  }
                  description="تظهر هنا الأسر التي لها مواعيد دفع محددة فقط."
                />
              ) : (
                <ul className="grid gap-3" aria-label="المطلوب تحصيله">
                  {rows.map((r) => (
                    <li key={r.key}>
                      <CollectionRow
                        row={r}
                        today={data.today}
                        schoolName={school?.name ?? ""}
                        templates={
                          school?.messageTemplates ?? DEFAULT_MESSAGE_TEMPLATES
                        }
                      />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        }}
      </QueryState>
    </PageContainer>
  );
}

function CollectionRow({
  row: r,
  today,
  schoolName,
  templates,
}: {
  today: string;
  row: MonthCollectionRow;
  schoolName: string;
  templates: { reminder: string; dueSoon: string };
}) {
  const record = useRecordReminder();
  const message = monthReminderMessage(
    {
      reminder: templates.reminder,
      dueSoon: templates.dueSoon ?? DEFAULT_MESSAGE_TEMPLATES.dueSoon,
    },
    r,
    schoolName,
  );
  const url = whatsappUrl(r.guardianPhone, message);

  const remind = () => {
    if (!url) return;
    // Open first (a pop-up blocker only allows it inside the tap), then log.
    const opened = window.open(url, "_blank");
    if (!opened) {
      toast.error("لم يُفتح واتساب. اسمح للموقع بفتح النوافذ ثم اضغط من جديد.");
      return;
    }
    opened.opener = null;
    record.mutate({ familyAccountId: r.familyAccountId, key: crypto.randomUUID() }, {
      onError: () =>
        toast.error("فُتح واتساب لكن تعذّر تسجيل التذكير. حاول مرة أخرى."),
    });
  };

  return (
    <article
      aria-label={r.guardianName}
      className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-[1fr_auto] sm:items-center"
    >
      <div className="grid min-w-0 gap-1">
        <Link
          to={`/families/${r.familyAccountId}`}
          className="truncate text-base font-semibold hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none max-md:flex max-md:min-h-11 max-md:items-center"
        >
          {r.guardianName}
        </Link>
        <PhoneText
          value={r.guardianPhone}
          className="justify-self-start text-small text-muted-foreground"
        />
        <p className="text-small text-muted-foreground">
          {r.late && r.oldestLateDate
            ? r.oldestLateDate === today
              ? "موعد الدفع اليوم"
              : `متأخر منذ ${formatDateAr(r.oldestLateDate)}`
            : r.nextDueDate
              ? `موعد الدفع ${formatDateAr(r.nextDueDate)}`
              : null}
          {r.late && r.thisMonthMinor > 0 && (
            <>
              {" · ويستحق هذا الشهر "}
              <MoneyText value={money(r.thisMonthMinor, r.currency)} />
            </>
          )}
        </p>
        <p
          className="text-caption text-muted-foreground"
          data-testid="last-reminder"
        >
          {r.lastReminderAt
            ? `آخر تذكير: ${relativeTimeAr(r.lastReminderAt)}${
                r.lastReminderByName ? ` — ${r.lastReminderByName}` : ""
              }`
            : "آخر تذكير: لم يُرسل بعد"}
        </p>
      </div>
      <div className="flex items-center justify-between gap-3 sm:justify-end">
        <div className="grid justify-items-end">
          <span className="text-caption text-muted-foreground">
            {r.late ? "المتأخر" : "المستحق"}
          </span>
          <MoneyText
            value={money(r.askMinor, r.currency)}
            className={cn(
              "text-lg font-semibold",
              r.late && "text-destructive",
            )}
          />
        </div>
        <Button
          type="button"
          onClick={remind}
          disabled={!url || record.isPending}
          title={url ? undefined : "لا يوجد رقم هاتف صالح"}
        >
          <MessageCircleIcon />
          تذكير عبر واتساب
        </Button>
      </div>
    </article>
  );
}

import type { ReactNode } from "react";
import { PencilIcon, PlusIcon, XCircleIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { IconButton } from "@/components/ui/icon-button";
import { MoneyText } from "@/components/ui/money-text";
import { WriteButton } from "@/components/ui/write-button";
import { cn } from "@/lib/utils";
import { weekDays } from "@/shared/canteen";
import { formatDateAr } from "@/shared/dates";
import { money } from "@/shared/money";
import type {
  CanteenPurchaseItem,
  CanteenRevenueItem,
  CanteenWeek,
  Id,
  IsoDate,
} from "@/shared/schemas";

/** null while one branch is shown: its name would say nothing. */
type BranchName = ((id: Id) => string) | null;

function Line({
  title,
  badge,
  detail,
  children,
}: {
  title: ReactNode;
  badge?: ReactNode;
  detail?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <li className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-1 py-2">
      <div className="grid min-w-0 flex-1 basis-48 gap-0.5">
        <span className="flex flex-wrap items-center gap-2 font-medium break-words">
          {title}
          {badge}
        </span>
        {detail && (
          <span className="text-small text-muted-foreground">{detail}</span>
        )}
      </div>
      <div className="ms-auto flex items-center gap-1">{children}</div>
    </li>
  );
}

const Cancelled = () => <Badge variant="secondary">ملغى</Badge>;

/** The amount with what may be done to its row; `of` says which row to a screen reader. */
function AmountAndActions<T extends CanteenRevenueItem | CanteenPurchaseItem>({
  row,
  amountMinor,
  of,
  onEdit,
  onCancel,
}: {
  row: T;
  amountMinor: number;
  of: string;
  onEdit: (row: T) => void;
  onCancel: (row: T) => void;
}) {
  return (
    <>
      <MoneyText
        value={money(amountMinor, row.currency)}
        className={cn(
          "me-2 font-semibold",
          row.status === "cancelled" &&
            "font-normal text-muted-foreground line-through",
        )}
      />
      {row.canEdit && (
        <IconButton
          label={`تعديل ${of}`}
          icon={<PencilIcon />}
          onClick={() => onEdit(row)}
        />
      )}
      {row.canCancel && (
        <IconButton
          label={`إلغاء ${of}`}
          icon={<XCircleIcon />}
          onClick={() => onCancel(row)}
        />
      )}
    </>
  );
}

/**
 * The days of the week with what each took. With one branch every day shows,
 * the missing ones with «إدخال»; with several, only what was recorded.
 */
export function RevenueDays({
  week,
  branchName,
  mayCreate,
  onEnter,
  onEdit,
  onCancel,
}: {
  week: CanteenWeek;
  branchName: BranchName;
  mayCreate: boolean;
  onEnter: (date: IsoDate) => void;
  onEdit: (row: CanteenRevenueItem) => void;
  onCancel: (row: CanteenRevenueItem) => void;
}) {
  const line = (r: CanteenRevenueItem) => (
    <Line
      key={r.id}
      title={formatDateAr(r.date)}
      badge={
        r.status === "cancelled" ? (
          <Cancelled />
        ) : r.date === week.today ? (
          <Badge>اليوم</Badge>
        ) : undefined
      }
      detail={
        <>
          {branchName && <>{branchName(r.branchId)} · </>}
          الورق: <MoneyText value={money(r.paperMinor, r.currency)} /> · الحديد:{" "}
          <MoneyText value={money(r.coinsMinor, r.currency)} />
          {r.notes && <> · {r.notes}</>}
        </>
      }
    >
      <AmountAndActions
        row={r}
        amountMinor={r.paperMinor + r.coinsMinor}
        of={`إيراد ${formatDateAr(r.date)}`}
        onEdit={onEdit}
        onCancel={onCancel}
      />
    </Line>
  );
  return (
    <ul aria-label="إيراد أيام الأسبوع" className="divide-y">
      {week.branch === null
        ? week.revenues.map(line)
        : weekDays(week.from).flatMap((day) => {
            const rows = week.revenues.filter((r) => r.date === day);
            const entered = rows.some((r) => r.status === "recorded");
            return [
              ...rows.map(line),
              ...(entered
                ? []
                : [
                    <Line
                      key={day}
                      title={
                        <span className="font-normal text-muted-foreground">
                          {formatDateAr(day)}
                        </span>
                      }
                      badge={
                        day === week.today ? <Badge>اليوم</Badge> : undefined
                      }
                    >
                      {day <= week.today && (
                        <span className="text-small text-muted-foreground">
                          لم يُدخل
                        </span>
                      )}
                      {day <= week.today && mayCreate && (
                        <WriteButton
                          needsBranch
                          variant="outline"
                          aria-label={`إدخال إيراد ${formatDateAr(day)}`}
                          onClick={() => onEnter(day)}
                        >
                          <PlusIcon aria-hidden />
                          إدخال
                        </WriteButton>
                      )}
                    </Line>,
                  ]),
            ];
          })}
    </ul>
  );
}

/** The week's invoices, the cancelled ones struck through. */
export function PurchaseLines({
  purchases,
  branchName,
  onEdit,
  onCancel,
}: {
  purchases: readonly CanteenPurchaseItem[];
  branchName: BranchName;
  onEdit: (row: CanteenPurchaseItem) => void;
  onCancel: (row: CanteenPurchaseItem) => void;
}) {
  return (
    <ul aria-label="مشتريات الأسبوع" className="divide-y">
      {purchases.map((p) => (
        <Line
          key={p.id}
          title={p.description}
          badge={p.status === "cancelled" ? <Cancelled /> : undefined}
          detail={
            <>
              {branchName && <>{branchName(p.branchId)} · </>}
              {formatDateAr(p.date)}
            </>
          }
        >
          <AmountAndActions
            row={p}
            amountMinor={p.amountMinor}
            of={`فاتورة ${p.description}`}
            onEdit={onEdit}
            onCancel={onCancel}
          />
        </Line>
      ))}
    </ul>
  );
}

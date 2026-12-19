import { useState } from "react";
import { useSearchParams } from "react-router";
import { PlusIcon, TagsIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/form-field";
import { Notice } from "@/components/ui/notice";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { QueryState } from "@/components/ui/query-state";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EmptyState } from "@/components/ui/states";
import { useCashDay, useCashOverview } from "@/hooks/queries";
import { formatDateAr } from "@/shared/dates";
import { IsoDate, type CashDayView, type Expense } from "@/shared/schemas";
import { ReceiptSheet } from "@/features/payments/components/ReceiptSheet";
import { CashDayEntries, CashDayFigures } from "../components/CashDayParts";
import { CategoriesSheet } from "../components/CategoriesSheet";
import { ClosingsList } from "../components/ClosingsList";
import { ExpenseSheet } from "../components/ExpenseSheet";

/**
 * «الصندوق» (DEC-030): today's cash in the branch drawer (opening, in,
 * out, expected), two big buttons «إضافة مصروف» and «إقفال اليوم», what
 * happened today, then the closed days. `?date=` shows another day,
 * `?box=` another cashbox when several are visible.
 */
export default function CashPage() {
  const [params, setParams] = useSearchParams();
  const overview = useCashOverview();
  const boxes = overview.data ?? [];
  const boxId =
    boxes.find((b) => b.cashboxId === params.get("box"))?.cashboxId ??
    boxes[0]?.cashboxId ??
    null;
  const dateParam = IsoDate.safeParse(params.get("date"));
  const date = dateParam.success ? dateParam.data : null;
  const day = useCashDay(boxId, date);

  const set = (patch: Record<string, string | null>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(patch)) {
          if (v === null) next.delete(k);
          else next.set(k, v);
        }
        return next;
      },
      { replace: true },
    );

  return (
    <PageContainer>
      <PageHeader
        title="الصندوق"
        description="نقد اليوم في صندوق الفرع: ما دخل وما خرج، ثم إقفال اليوم بالمبلغ المعدود."
      />
      <QueryState
        query={overview}
        isEmpty={(d) => d.length === 0}
        empty={
          <EmptyState
            title="لا صندوق لهذا الفرع"
            description="يُنشأ الصندوق مع الفرع؛ اختر فرعاً من أعلى الصفحة."
          />
        }
      >
        {(list) => (
          <>
            {list.length > 1 && (
              <Field label="الصندوق" className="sm:max-w-sm">
                {(a11y) => (
                  <Select
                    value={boxId ?? ""}
                    onValueChange={(v) => set({ box: v, date: null })}
                  >
                    <SelectTrigger {...a11y} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {list.map((b) => (
                        <SelectItem key={b.cashboxId} value={b.cashboxId}>
                          {b.branchName} — {b.cashboxName}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </Field>
            )}
            <QueryState query={day}>
              {(view) => (
                <CashDay
                  view={view}
                  onShowDay={(d) => set({ date: d === view.today ? null : d })}
                />
              )}
            </QueryState>
          </>
        )}
      </QueryState>
    </PageContainer>
  );
}

function CashDay({
  view,
  onShowDay,
}: {
  view: CashDayView;
  onShowDay: (date: IsoDate) => void;
}) {
  const [expense, setExpense] = useState<{ edit?: Expense } | null>(null);
  const [categories, setCategories] = useState(false);
  const [receipt, setReceipt] = useState<string | null>(null);
  const isToday = view.date === view.today;
  const earlier = view.pendingDays.filter((d) => d < view.today);

  return (
    <>
      {earlier.length > 0 && (
        <Notice
          tone="warning"
          title={`لم يُقفل يوم ${formatDateAr(earlier[0] ?? view.today)}`}
          actions={
            view.date !== earlier[0] && (
              <Button
                variant="outline"
                onClick={() => onShowDay(earlier[0] ?? view.today)}
              >
                عرض يوم {formatDateAr(earlier[0] ?? view.today)}
              </Button>
            )
          }
        >
          {earlier.length > 1
            ? `أيام فيها نقد لم تُقفل: ${earlier.length}. تُقفل بالترتيب، الأقدم أولاً.`
            : "أقفله قبل إقفال اليوم."}
        </Notice>
      )}
      {!isToday && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="link"
            className="px-0"
            onClick={() => onShowDay(view.today)}
          >
            العودة إلى صندوق اليوم
          </Button>
        </div>
      )}
      <CashDayFigures view={view} />
      {isToday && !view.closing && view.can.addExpense && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Button
            size="lg"
            variant="outline"
            className="h-14 text-lead"
            onClick={() => setExpense({})}
          >
            <PlusIcon aria-hidden />
            إضافة مصروف
          </Button>
        </div>
      )}
      <CashDayEntries
        view={view}
        onEdit={(e) => setExpense({ edit: e })}
        onOpenReceipt={setReceipt}
      />
      <ClosingsList
        cashboxId={view.cashbox.id}
        selected={view.date}
        onOpen={onShowDay}
      />
      {view.can.manageCategories && (
        <div>
          <Button variant="ghost" onClick={() => setCategories(true)}>
            <TagsIcon aria-hidden />
            تصنيفات المصروفات
          </Button>
        </div>
      )}

      {expense && (
        <ExpenseSheet
          cashboxId={view.cashbox.id}
          currency={view.cashbox.currency}
          today={view.today}
          expense={expense.edit}
          onOpenChange={(o) => !o && setExpense(null)}
        />
      )}
      {categories && <CategoriesSheet onOpenChange={setCategories} />}
      {receipt && (
        <ReceiptSheet
          paymentId={receipt}
          onOpenChange={(o) => !o && setReceipt(null)}
        />
      )}
    </>
  );
}

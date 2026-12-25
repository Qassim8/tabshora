import { useState } from "react";
import { useSearchParams } from "react-router";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  PencilIcon,
  PlusIcon,
} from "lucide-react";
import { usePermission } from "@/auth/usePermission";
import { Button } from "@/components/ui/button";
import { DayOffNotice } from "@/components/ui/day-off-notice";
import { IconButton } from "@/components/ui/icon-button";
import { Notice } from "@/components/ui/notice";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { PageSection } from "@/components/ui/page-section";
import { QueryState } from "@/components/ui/query-state";
import { WriteButton } from "@/components/ui/write-button";
import { useBranches, useCanteenWeek } from "@/hooks/queries";
import { canteenWeekOf, isCanteenDay } from "@/shared/canteen";
import { addDays, formatDateAr } from "@/shared/dates";
import {
  IsoDate,
  type CanteenPurchaseItem,
  type CanteenRevenueItem,
  type CanteenWeek,
  type Id,
} from "@/shared/schemas";
import { CancelCanteenDialog } from "./CancelCanteenDialog";
import { CanteenFigures } from "./CanteenFigures";
import { CanteenTabs } from "./CanteenTabs";
import { PurchaseSheet } from "./PurchaseSheet";
import { RevenueSheet } from "./RevenueSheet";
import { PurchaseLines, RevenueDays } from "./WeekLists";

type Panel =
  | { kind: "revenue"; date: IsoDate; row?: CanteenRevenueItem }
  | { kind: "purchase"; date: IsoDate; row?: CanteenPurchaseItem };

/**
 * The canteen one week at a time: what each day took in paper and coins, the
 * invoices bought, and what is left. `?week=` holds any day of the
 * week shown; `?add=revenue` (the home page's button) opens today's entry.
 */
export function WeekView() {
  const [params, setParams] = useSearchParams();
  const asked = IsoDate.safeParse(params.get("week"));
  const week = useCanteenWeek(asked.success ? asked.data : null);
  // Today's entry is one press away whatever week is on screen.
  const now = useCanteenWeek(null).data;
  const mayCreate = usePermission("create", "canteen");
  const mayUpdate = usePermission("update", "canteen");
  const [panel, setPanel] = useState<Panel | null>(null);
  const [cancelling, setCancelling] = useState<{
    kind: "revenue" | "purchase";
    id: Id;
  } | null>(null);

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
  /** Shows the week of a day; this week needs nothing in the address. */
  const show = (date: IsoDate) =>
    set({
      add: null,
      week: now && canteenWeekOf(date).from === now.from ? null : date,
    });

  const todayRow = now?.revenues.find(
    (r) => r.date === now.today && r.status === "recorded",
  );
  // Nothing is recorded on a Friday: the week's days are still in the list.
  const mayToday =
    (!now || isCanteenDay(now.today)) && (todayRow ? mayUpdate : mayCreate);
  const todayPanel: Panel | null =
    now?.branch && mayToday
      ? { kind: "revenue", date: now.today, row: todayRow }
      : null;
  const open =
    panel ?? (params.get("add") === "revenue" ? todayPanel : null);
  // Correcting a row works on «كل الفروع» too: it knows its branch.
  const branch = open?.row
    ? { id: open.row.branchId, currency: open.row.currency }
    : now?.branch;
  const close = () => {
    setPanel(null);
    if (params.has("add")) set({ add: null });
  };

  return (
    <PageContainer>
      <PageHeader
        title="المقصف"
        description="إيراد كل يوم بالورق والحديد، وفواتير المشتريات، وصافي الأسبوع."
        actions={
          mayToday && (
            <WriteButton
              needsBranch
              disabled={!todayPanel}
              onClick={() => setPanel(todayPanel)}
            >
              {todayRow ? (
                <PencilIcon aria-hidden />
              ) : (
                <PlusIcon aria-hidden />
              )}
              {todayRow ? "تعديل إيراد اليوم" : "إدخال إيراد اليوم"}
            </WriteButton>
          )
        }
      />
      <CanteenTabs current="week" />
      <QueryState query={week}>
        {(w) => (
          <Week
            week={w}
            mayCreate={mayCreate}
            onShow={show}
            onOpen={setPanel}
            onCancel={setCancelling}
          />
        )}
      </QueryState>

      {open?.kind === "revenue" && now && branch && (
        <RevenueSheet
          key={open.row?.id ?? open.date}
          branch={branch}
          date={open.date}
          today={now.today}
          row={open.row}
          onOpenChange={(o) => !o && close()}
          onSaved={show}
        />
      )}
      {open?.kind === "purchase" && now && branch && (
        <PurchaseSheet
          key={open.row?.id ?? "new"}
          branch={branch}
          date={open.date}
          today={now.today}
          row={open.row}
          onOpenChange={(o) => !o && close()}
          onSaved={show}
        />
      )}
      {cancelling && (
        <CancelCanteenDialog
          target={cancelling}
          onClose={() => setCancelling(null)}
        />
      )}
    </PageContainer>
  );
}

function Week({
  week: w,
  mayCreate,
  onShow,
  onOpen,
  onCancel,
}: {
  week: CanteenWeek;
  mayCreate: boolean;
  onShow: (date: IsoDate) => void;
  onOpen: (panel: Panel) => void;
  onCancel: (target: { kind: "revenue" | "purchase"; id: Id }) => void;
}) {
  const branches = useBranches();
  const branchName =
    w.branch === null
      ? (id: Id) => branches.data?.find((b) => b.id === id)?.name ?? "—"
      : null;
  const isThisWeek = canteenWeekOf(w.today).from === w.from;
  return (
    <>
      {!isCanteenDay(w.today) && (
        <DayOffNotice mayFill={mayCreate && w.branch !== null} />
      )}
      <nav aria-label="اختيار الأسبوع" className="grid justify-items-start gap-1">
        <div className="flex items-center gap-3 max-sm:w-full">
          <IconButton
            variant="outline"
            label="الأسبوع السابق"
            icon={<ChevronRightIcon />}
            onClick={() => onShow(addDays(w.from, -7))}
          />
          <span
            aria-live="polite"
            className="min-w-0 font-semibold max-sm:flex-1 max-sm:text-center"
          >
            {isThisWeek ? "هذا الأسبوع: " : ""}
            {formatDateAr(w.from)} – {formatDateAr(w.to)}
          </span>
          <IconButton
            variant="outline"
            label="الأسبوع التالي"
            icon={<ChevronLeftIcon />}
            disabled={addDays(w.from, 7) > w.today}
            onClick={() => onShow(addDays(w.from, 7))}
          />
        </div>
        {!isThisWeek && (
          <Button
            variant="link"
            className="px-0"
            onClick={() => onShow(w.today)}
          >
            العودة إلى هذا الأسبوع
          </Button>
        )}
      </nav>
      {w.branch === null && (
        <Notice tone="info">
          اختر فرعاً من أعلى الصفحة لإدخال إيراد المقصف ومشترياته.
        </Notice>
      )}
      <section aria-label="أرقام الأسبوع" className="grid gap-3">
        {w.totals.map((t) => (
          <CanteenFigures key={t.currency} totals={t} />
        ))}
      </section>
      <PageSection title="الإيراد اليومي">
        {w.branch === null && w.revenues.length === 0 ? (
          <Empty>لا إيراد مسجَّل في هذا الأسبوع.</Empty>
        ) : (
          <RevenueDays
            week={w}
            branchName={branchName}
            mayCreate={mayCreate}
            onEnter={(date) => onOpen({ kind: "revenue", date })}
            onEdit={(row) => onOpen({ kind: "revenue", date: row.date, row })}
            onCancel={(row) => onCancel({ kind: "revenue", id: row.id })}
          />
        )}
      </PageSection>
      <PageSection
        title="مشتريات الأسبوع"
        actions={
          mayCreate && (
            <WriteButton
              needsBranch
              variant="outline"
              onClick={() =>
                onOpen({
                  kind: "purchase",
                  // An older week's invoice (and a Friday's) is dated in the week shown.
                  date: w.today < w.to ? w.today : w.to,
                })
              }
            >
              <PlusIcon aria-hidden />
              إضافة فاتورة
            </WriteButton>
          )
        }
      >
        {w.purchases.length === 0 ? (
          <Empty>لا مشتريات مسجَّلة في هذا الأسبوع.</Empty>
        ) : (
          <PurchaseLines
            purchases={w.purchases}
            branchName={branchName}
            onEdit={(row) => onOpen({ kind: "purchase", date: row.date, row })}
            onCancel={(row) => onCancel({ kind: "purchase", id: row.id })}
          />
        )}
      </PageSection>
    </>
  );
}

const Empty = ({ children }: { children: string }) => (
  <p className="text-small text-muted-foreground">{children}</p>
);

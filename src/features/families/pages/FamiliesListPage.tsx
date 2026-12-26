import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import type { ColumnDef } from "@tanstack/react-table";
import {
  EyeIcon,
  ListChecksIcon,
  MessageCircleIcon,
  ReceiptIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { PayerNumber } from "@/components/ui/payer-number";
import { PhoneText } from "@/components/ui/phone-text";
import { QueryState } from "@/components/ui/query-state";
import { EmptyState } from "@/components/ui/states";
import { StatusBadge } from "@/components/ui/status-badge";
import { SearchField, Toolbar } from "@/components/ui/toolbar";
import { usePermission } from "@/auth/usePermission";
import { WriteButton } from "@/components/ui/write-button";
import {
  useFamilies,
  useFamilyCounts,
  useSchoolSettings,
} from "@/hooks/queries";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import {
  FamilyFilter,
  type AccountSummary,
  type FamilyListItem,
} from "@/shared/schemas";
import { ApplyPriceListSheet } from "../components/ApplyPriceListSheet";
import { FamilyCard } from "../components/FamilyCard";
import { reminderUrl } from "../lib/reminder";
import { ReceivePaymentButton } from "@/features/payments/components/ReceivePaymentButton";
import { FamilyFilterButtons } from "../components/FamilyFilterButtons";
import { MoneyStack } from "../components/MoneyStack";

const pick =
  (
    key: keyof Pick<
      AccountSummary,
      "netMinor" | "paidMinor" | "remainingMinor" | "overdueMinor"
    >,
  ) =>
  (f: FamilyListItem) =>
    f.summaries.map((s) => ({ currency: s.currency, amountMinor: s[key] }));
const net = pick("netMinor");
const paid = pick("paidMinor");
const remaining = pick("remainingMinor");
const overdue = pick("overdueMinor");

/**
 * «تحصيل الرسوم» (DEC-024/028): every payer with what is left and late for
 * the selected year. Searches any guardian or child; buttons filter by status.
 */
export default function FamiliesListPage() {
  const navigate = useNavigate();
  const school = useSchoolSettings().data;
  const canApply = usePermission("update", "fees");
  const canReceipts = usePermission("view", "payments");
  const [applying, setApplying] = useState(false);
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const filterParam = FamilyFilter.safeParse(params.get("filter"));
  const filter = filterParam.success ? filterParam.data : undefined;
  const page = Math.max(1, Number(params.get("page")) || 1);
  const pageSize = Math.min(200, Math.max(1, Number(params.get("size")) || 20));
  const search = useDebouncedValue(q);

  const set = (patch: Record<string, string | null>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(patch)) {
          if (v === null || v === "") next.delete(k);
          else next.set(k, v);
        }
        if (!("page" in patch)) next.delete("page");
        return next;
      },
      { replace: true },
    );

  const families = useFamilies({
    page,
    pageSize,
    search: search || undefined,
    filter,
  });
  const counts = useFamilyCounts(search);
  const isFiltered = q !== "" || filter !== undefined;

  const columns = useMemo<ColumnDef<FamilyListItem>[]>(
    () => [
      {
        id: "guardian",
        header: "ولي الأمر الدافع",
        enableHiding: false,
        cell: ({ row }) => (
          <Link
            to={`/families/${row.original.familyAccountId}`}
            className="grid rounded-sm hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <span className="font-medium">{row.original.guardianName}</span>
            <PhoneText
              value={row.original.guardianPhone}
              className="text-caption text-muted-foreground"
            />
            <PayerNumber
              value={row.original.payerNumber}
              className="text-caption text-muted-foreground"
            />
            {row.original.matchedVia && (
              <span className="text-caption text-muted-foreground">
                وُجد عبر {row.original.matchedVia}
              </span>
            )}
          </Link>
        ),
      },
      {
        id: "children",
        header: "الأبناء",
        cell: ({ row }) => (
          <span className="line-clamp-2 max-w-56 text-small">
            {row.original.children.length === 0
              ? "—"
              : row.original.children
                  .map((c) => c.fullName.split(" ")[0])
                  .join("، ")}
          </span>
        ),
      },
      {
        id: "net",
        header: () => <span className="block text-end">المطلوب</span>,
        cell: ({ row }) => <MoneyStack rows={net(row.original)} />,
      },
      {
        id: "paid",
        header: () => <span className="block text-end">المدفوع</span>,
        cell: ({ row }) => <MoneyStack rows={paid(row.original)} />,
      },
      {
        id: "remaining",
        header: () => <span className="block text-end">المتبقي</span>,
        enableHiding: false,
        cell: ({ row }) => (
          <MoneyStack
            rows={remaining(row.original)}
            className="grid justify-items-end font-medium"
          />
        ),
      },
      {
        id: "overdue",
        header: () => <span className="block text-end">المتأخر</span>,
        enableHiding: false,
        cell: ({ row }) =>
          row.original.hasSchedule ? (
            <MoneyStack rows={overdue(row.original)} danger />
          ) : (
            <span className="block text-end text-caption text-muted-foreground">
              بلا مواعيد دفع
            </span>
          ),
      },
      {
        id: "standing",
        header: "الحالة",
        cell: ({ row }) => (
          <StatusBadge kind="standing" status={row.original.standing} />
        ),
      },
      {
        id: "receive",
        header: () => <span className="sr-only">استلام دفعة</span>,
        enableHiding: false,
        cell: ({ row }) => (
          <ReceivePaymentButton
            familyAccountId={row.original.familyAccountId}
            size="sm"
            variant="outline"
          />
        ),
      },
    ],
    [],
  );

  return (
    <PageContainer>
      <PageHeader
        title="تحصيل الرسوم"
        description="ابحث عن ولي الأمر أو أحد أبنائه لترى المتبقي عليه ومواعيد دفعه."
        actions={
          <>
            {canReceipts && (
              <Button asChild variant="outline">
                <Link to="/payments">
                  <ReceiptIcon />
                  الإيصالات
                </Link>
              </Button>
            )}
            {canApply && (
              <WriteButton variant="outline" onClick={() => setApplying(true)}>
                <ListChecksIcon />
                تطبيق أسعار الصفوف
              </WriteButton>
            )}
          </>
        }
      />
      {applying && (
        <ApplyPriceListSheet onOpenChange={(o) => !o && setApplying(false)} />
      )}
      <div className="grid gap-3">
        <Toolbar>
          <SearchField
            value={q}
            onChange={(v) => set({ q: v })}
            label="بحث في أولياء الأمور"
            placeholder="اسم ولي الأمر أو الطالب أو الهاتف أو رقم ولي الأمر"
            className="sm:w-96"
          />
          {isFiltered && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => set({ q: null, filter: null })}
            >
              مسح
            </Button>
          )}
        </Toolbar>
        <FamilyFilterButtons
          value={filter}
          counts={counts.data}
          onChange={(v) => set({ filter: v })}
        />
        <QueryState query={families}>
          {(data) => (
            <DataTable
              caption="تحصيل الرسوم"
              columns={columns}
              data={data}
              getRowId={(f) => f.familyAccountId}
              onPageChange={(p) => set({ page: String(p) })}
              onPageSizeChange={(s) => set({ size: String(s) })}
              enableColumnHiding
              isFetching={families.isFetching}
              onRowClick={(f) =>
                void navigate(`/families/${f.familyAccountId}`)
              }
              rowActions={() => [
                {
                  label: "فتح الصفحة",
                  icon: <EyeIcon />,
                  onSelect: (f) =>
                    void navigate(`/families/${f.familyAccountId}`),
                },
                {
                  label: "تذكير عبر واتساب",
                  icon: <MessageCircleIcon />,
                  onSelect: (f) => {
                    const url = reminderUrl(
                      f.guardianPhone,
                      f.guardianName,
                      f.summaries,
                      school,
                    );
                    if (url) window.open(url, "_blank", "noopener");
                  },
                },
              ]}
              empty={
                <EmptyState
                  title={
                    isFiltered ? "لا يوجد أحد مطابق" : "لا يوجد أولياء أمور بعد"
                  }
                  description={
                    isFiltered
                      ? "جرّب جزءاً من الاسم أو آخر أرقام الهاتف، أو اختر «الكل»."
                      : "يظهر ولي الأمر هنا عند تسجيل أول ابن له."
                  }
                />
              }
              renderMobileCard={(f) => <FamilyCard family={f} />}
            />
          )}
        </QueryState>
      </div>
    </PageContainer>
  );
}

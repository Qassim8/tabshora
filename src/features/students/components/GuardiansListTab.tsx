import { useMemo } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { EyeIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { PayerNumber } from "@/components/ui/payer-number";
import { PhoneText } from "@/components/ui/phone-text";
import { QueryState } from "@/components/ui/query-state";
import { EmptyState } from "@/components/ui/states";
import { SearchField, Toolbar } from "@/components/ui/toolbar";
import { FamilyCard } from "@/features/families/components/FamilyCard";
import { MoneyStack } from "@/features/families/components/MoneyStack";
import { ReceivePaymentButton } from "@/features/payments/components/ReceivePaymentButton";
import { useFamilies, useFamilyCounts } from "@/hooks/queries";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { cn } from "@/lib/utils";
import { formatDateAr } from "@/shared/dates";
import type { FamilyListItem } from "@/shared/schemas";

const amounts = (f: FamilyListItem, key: "remainingMinor" | "overdueMinor") =>
  f.summaries.map((s) => ({ currency: s.currency, amountMinor: s[key] }));

/**
 * «أولياء الأمور» (DEC-042): a tab of the students page, so the sidebar keeps
 * its six items. The guardian, their children and what is left and late; one
 * click opens the guardian's page. Two filters only: «عليه مستحقات» | «الكل».
 */
export function GuardiansListTab() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const owing = params.get("filter") !== "all";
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
    filter: owing ? "remaining" : undefined,
  });
  const counts = useFamilyCounts(search);

  const columns = useMemo<ColumnDef<FamilyListItem>[]>(
    () => [
      {
        id: "guardian",
        header: "ولي الأمر",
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
          </Link>
        ),
      },
      {
        id: "children",
        header: () => <span className="block text-end">الأبناء</span>,
        cell: ({ row }) => (
          <span className="tabular block text-end">
            {row.original.childrenCount}
          </span>
        ),
      },
      {
        id: "remaining",
        header: () => <span className="block text-end">المتبقي</span>,
        enableHiding: false,
        cell: ({ row }) => (
          <MoneyStack
            rows={amounts(row.original, "remainingMinor")}
            className="grid justify-items-end font-medium"
          />
        ),
      },
      {
        id: "overdue",
        header: () => <span className="block text-end">المتأخر</span>,
        cell: ({ row }) =>
          row.original.hasSchedule ? (
            <MoneyStack rows={amounts(row.original, "overdueMinor")} danger />
          ) : (
            <span className="block text-end text-caption text-muted-foreground">
              بلا مواعيد دفع
            </span>
          ),
      },
      {
        id: "lastPayment",
        header: "آخر دفعة",
        cell: ({ row }) =>
          row.original.lastPaymentOn ? (
            <span className="tabular text-small">
              {formatDateAr(row.original.lastPaymentOn)}
            </span>
          ) : (
            <span className="text-caption text-muted-foreground">
              لا توجد دفعات
            </span>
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

  const options = [
    { owing: true, label: "عليه مستحقات", count: counts.data?.remaining },
    { owing: false, label: "الكل", count: counts.data?.all },
  ];

  return (
    <div className="grid gap-3">
      <Toolbar>
        <SearchField
          value={q}
          onChange={(v) => set({ q: v })}
          label="بحث في أولياء الأمور"
          placeholder="اسم ولي الأمر أو هاتفه أو رقمه في المدرسة"
          className="sm:w-96"
        />
        {q !== "" && (
          <Button variant="ghost" size="sm" onClick={() => set({ q: null })}>
            مسح
          </Button>
        )}
      </Toolbar>
      <div
        role="group"
        aria-label="عرض أولياء الأمور"
        className="flex min-w-0 flex-wrap gap-2"
      >
        {options.map((o) => (
          <button
            key={o.label}
            type="button"
            aria-pressed={owing === o.owing}
            onClick={() => set({ filter: o.owing ? null : "all" })}
            className={cn(
              "inline-flex h-11 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none sm:h-9",
              owing === o.owing
                ? "border-primary bg-primary text-primary-foreground"
                : "bg-card hover:bg-accent",
            )}
          >
            {o.label}
            {o.count !== undefined && (
              <span
                className={cn(
                  "tabular rounded-full px-2 text-xs",
                  owing === o.owing ? "bg-primary-foreground/20" : "bg-muted",
                )}
              >
                {o.count}
              </span>
            )}
          </button>
        ))}
      </div>
      <QueryState query={families}>
        {(data) => (
          <DataTable
            caption="أولياء الأمور"
            columns={columns}
            data={data}
            getRowId={(f) => f.familyAccountId}
            onPageChange={(p) => set({ page: String(p) })}
            onPageSizeChange={(s) => set({ size: String(s) })}
            isFetching={families.isFetching}
            onRowClick={(f) => void navigate(`/families/${f.familyAccountId}`)}
            rowActions={() => [
              {
                label: "فتح الصفحة",
                icon: <EyeIcon />,
                onSelect: (f) =>
                  void navigate(`/families/${f.familyAccountId}`),
              },
            ]}
            empty={
              <EmptyState
                title={
                  q !== "" || owing
                    ? "لا يوجد ولي أمر مطابق"
                    : "لا يوجد أولياء أمور بعد"
                }
                description={
                  owing
                    ? "لا أحد عليه مستحقات الآن. اختر «الكل» لرؤية كل أولياء الأمور."
                    : "يظهر ولي الأمر هنا عند تسجيل أول أسرة."
                }
              />
            }
            renderMobileCard={(f) => (
              <FamilyCard family={f} showLastPayment />
            )}
          />
        )}
      </QueryState>
    </div>
  );
}

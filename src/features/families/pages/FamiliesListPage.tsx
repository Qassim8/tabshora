import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { EyeIcon, ListChecksIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { FilterSelect } from "@/components/ui/filter-select";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { PhoneText } from "@/components/ui/phone-text";
import { QueryState } from "@/components/ui/query-state";
import { EmptyState } from "@/components/ui/states";
import { StatusBadge } from "@/components/ui/status-badge";
import { SearchField, Toolbar } from "@/components/ui/toolbar";
import { usePermission } from "@/auth/usePermission";
import { WriteButton } from "@/components/ui/write-button";
import { useFamilies } from "@/hooks/queries";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { familyFilterLabels } from "@/shared/labels";
import {
  FamilyFilter,
  type AccountSummary,
  type FamilyListItem,
} from "@/shared/schemas";
import { ApplyPriceListSheet } from "../components/ApplyPriceListSheet";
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

const filterOptions = FamilyFilter.options.map((v) => ({
  value: v,
  label: familyFilterLabels[v],
}));

/**
 * Family accounts (DEC-024): what each family owes for the selected year,
 * searchable by guardian/child name or phone.
 */
export default function FamiliesListPage() {
  const navigate = useNavigate();
  const canApply = usePermission("update", "fees");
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
          </Link>
        ),
      },
      {
        id: "children",
        header: "الأبناء",
        cell: ({ row }) => (
          <span className="tabular">{row.original.childrenCount}</span>
        ),
      },
      {
        id: "net",
        header: () => <span className="block text-end">الصافي</span>,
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
              بلا جدول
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
    ],
    [],
  );

  return (
    <PageContainer>
      <PageHeader
        title="حسابات الأسر"
        description="الرسوم على أبناء كل أسرة ودفعاتها في العام المحدد. الدفعة تُسجَّل على الأسرة وتُوزَّع تلقائياً."
        actions={
          canApply && (
            <WriteButton variant="outline" onClick={() => setApplying(true)}>
              <ListChecksIcon />
              تطبيق قائمة الأسعار
            </WriteButton>
          )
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
            label="بحث في الأسر"
            placeholder="اسم ولي الأمر أو الابن أو الهاتف"
          />
          <FilterSelect
            label="حالة الأسرة"
            allLabel="كل الأسر"
            value={filter ?? null}
            onChange={(v) => set({ filter: v })}
            options={filterOptions}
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
        <QueryState query={families}>
          {(data) => (
            <DataTable
              caption="حسابات الأسر"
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
                  label: "فتح حساب الأسرة",
                  icon: <EyeIcon />,
                  onSelect: (f) =>
                    void navigate(`/families/${f.familyAccountId}`),
                },
              ]}
              empty={
                <EmptyState
                  title={isFiltered ? "لا توجد أسر مطابقة" : "لا توجد أسر بعد"}
                  description={
                    isFiltered
                      ? "غيّر كلمة البحث أو التصفية."
                      : "يُنشأ حساب الأسرة مع تسجيل أول ابن لولي الأمر الدافع."
                  }
                />
              }
              renderMobileCard={(f, actions) => (
                <div className="grid gap-3 rounded-xl border bg-card p-4">
                  <div className="flex items-start justify-between gap-2">
                    <Link
                      to={`/families/${f.familyAccountId}`}
                      className="grid min-w-0 rounded-sm focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                    >
                      <span className="truncate font-medium">
                        {f.guardianName}
                      </span>
                      <span className="text-caption text-muted-foreground">
                        الأبناء:{" "}
                        <span className="tabular">{f.childrenCount}</span>
                      </span>
                    </Link>
                    {actions}
                  </div>
                  <dl className="grid grid-cols-2 gap-2 text-small">
                    <div className="grid gap-0.5">
                      <dt className="text-caption text-muted-foreground">
                        المتبقي
                      </dt>
                      <dd className="font-medium">
                        <MoneyStack rows={remaining(f)} className="grid" />
                      </dd>
                    </div>
                    <div className="grid gap-0.5">
                      <dt className="text-caption text-muted-foreground">
                        المتأخر
                      </dt>
                      <dd>
                        {f.hasSchedule ? (
                          <MoneyStack
                            rows={overdue(f)}
                            className="grid"
                            danger
                          />
                        ) : (
                          <span className="text-muted-foreground">
                            بلا جدول
                          </span>
                        )}
                      </dd>
                    </div>
                  </dl>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge kind="standing" status={f.standing} />
                    <PhoneText
                      value={f.guardianPhone}
                      className="text-caption text-muted-foreground"
                    />
                  </div>
                </div>
              )}
            />
          )}
        </QueryState>
      </div>
    </PageContainer>
  );
}

import { useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { PencilIcon, PlusIcon, TagsIcon, XCircleIcon } from "lucide-react";
import { usePermission } from "@/auth/usePermission";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { FilterSelect } from "@/components/ui/filter-select";
import { MoneyText } from "@/components/ui/money-text";
import { QueryState } from "@/components/ui/query-state";
import { EmptyState } from "@/components/ui/states";
import { SearchField, Toolbar } from "@/components/ui/toolbar";
import { WriteButton } from "@/components/ui/write-button";
import { CancelExpenseDialog } from "@/features/cash/components/CancelExpenseDialog";
import { CategoriesSheet } from "@/features/cash/components/CategoriesSheet";
import { ExpenseSheet } from "@/features/cash/components/ExpenseSheet";
import { PeriodPicker } from "@/features/reports/components/PeriodPicker";
import { useReportPeriod } from "@/features/reports/hooks/useReportPeriod";
import {
  useBranches,
  useCashOverview,
  useExpenseCategories,
  useExpenses,
} from "@/hooks/queries";
import { useBranchMode } from "@/hooks/useBranchMode";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useToday } from "@/hooks/useToday";
import { cn } from "@/lib/utils";
import { formatDateAr } from "@/shared/dates";
import { paymentMethodLabels } from "@/shared/labels";
import { money } from "@/shared/money";
import type { ExpenseListItem, ExpenseListResult } from "@/shared/schemas";
import { useListParams } from "../hooks/useListParams";

/**
 * «المصروفات»: every expense of the period with its total, by category.
 * The same sheets as «الصندوق» add, edit and cancel one, and keep the
 * categories, so the rules of the closed day hold here too (DEC-030).
 */
export function ExpensesTab() {
  const { get, set, q, page, pageSize } = useListParams();
  const { picker, range } = useReportPeriod();
  const search = useDebouncedValue(q);
  const today = useToday();
  const { single } = useBranchMode();
  const branches = useBranches();
  const boxes = useCashOverview();
  const categories = useExpenseCategories();
  const mayAdd = usePermission("create", "expenses");
  const mayManage = usePermission("create", "expense_categories");
  const all = categories.data?.categories ?? [];
  const categoryId = all.find((c) => c.id === get("category"))?.id;

  const expenses = useExpenses({
    page,
    pageSize,
    search: search || undefined,
    categoryId,
    ...range,
  });
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<ExpenseListItem | null>(null);
  const [cancelling, setCancelling] = useState<ExpenseListItem | null>(null);
  const [managing, setManaging] = useState(false);
  // «إضافة مصروف» needs one branch, so this is that branch's drawer.
  const box = boxes.data?.[0];
  const isFiltered = q !== "" || categoryId !== undefined;

  const columns = useMemo<ColumnDef<ExpenseListItem>[]>(
    () => [
      {
        id: "date",
        header: "التاريخ",
        cell: ({ row }) => formatDateAr(row.original.date),
      },
      {
        id: "description",
        header: "البيان",
        enableHiding: false,
        cell: ({ row }) => (
          <span className="flex flex-wrap items-center gap-2">
            {row.original.description}
            {row.original.status === "cancelled" && (
              <Badge variant="secondary">ملغى</Badge>
            )}
          </span>
        ),
      },
      {
        id: "category",
        header: "التصنيف",
        cell: ({ row }) => row.original.categoryName,
      },
      {
        id: "amount",
        header: "المبلغ",
        meta: { align: "end" },
        enableHiding: false,
        cell: ({ row }) => <Amount expense={row.original} />,
      },
      {
        id: "method",
        header: "الطريقة",
        cell: ({ row }) => paymentMethodLabels[row.original.method],
      },
      ...(!single
        ? [
            {
              id: "branch",
              header: "الفرع",
              cell: ({ row }) =>
                branches.data?.find((b) => b.id === row.original.branchId)
                  ?.name ?? "—",
            } satisfies ColumnDef<ExpenseListItem>,
          ]
        : []),
      {
        id: "by",
        header: "سجّله",
        cell: ({ row }) => row.original.createdByName,
      },
    ],
    [single, branches.data],
  );

  return (
    <div className="grid min-w-0 grid-cols-1 gap-3">
      <PeriodPicker {...picker} />
      <Toolbar>
        <SearchField
          value={q}
          onChange={(v) => set({ q: v })}
          label="بحث في المصروفات"
          placeholder="بيان المصروف"
        />
        <FilterSelect
          label="التصنيف"
          allLabel="كل التصنيفات"
          value={categoryId ?? null}
          onChange={(v) => set({ category: v })}
          options={all.map((c) => ({ value: c.id, label: c.name }))}
          className="sm:w-52"
        />
        <div className="flex flex-wrap gap-2 sm:ms-auto">
          {mayManage && (
            <Button variant="outline" onClick={() => setManaging(true)}>
              <TagsIcon aria-hidden />
              تصنيفات المصروفات
            </Button>
          )}
          {mayAdd && (
            <WriteButton needsBranch onClick={() => setAdding(true)}>
              <PlusIcon aria-hidden />
              إضافة مصروف
            </WriteButton>
          )}
        </div>
      </Toolbar>
      {range && (
        <>
          {expenses.data && <Total data={expenses.data} />}
          <QueryState query={expenses}>
            {(data) => (
              <DataTable
                caption="المصروفات"
                columns={columns}
                data={data}
                getRowId={(e) => e.id}
                onPageChange={(p) => set({ page: String(p) })}
                onPageSizeChange={(s) => set({ size: String(s) })}
                enableColumnHiding
                isFetching={expenses.isFetching}
                rowActions={(e) => [
                  ...(e.canEdit
                    ? [
                        {
                          label: "تعديل",
                          icon: <PencilIcon />,
                          onSelect: setEditing,
                        },
                      ]
                    : []),
                  ...(e.canCancel
                    ? [
                        {
                          label: "إلغاء المصروف",
                          icon: <XCircleIcon />,
                          destructive: true,
                          onSelect: setCancelling,
                        },
                      ]
                    : []),
                ]}
                empty={
                  <EmptyState
                    title={
                      isFiltered
                        ? "لا مصروفات مطابقة"
                        : "لا مصروفات في هذه الفترة"
                    }
                    description="اختر فترة أوسع من أعلى الصفحة."
                  />
                }
                renderMobileCard={(e, actions) => (
                  <article className="grid gap-1 rounded-xl border bg-card p-4">
                    <span className="flex items-start justify-between gap-2">
                      <span className="min-w-0 font-medium break-words">
                        {e.description}
                      </span>
                      {actions}
                    </span>
                    <span className="flex items-center justify-between gap-2 text-small text-muted-foreground">
                      <span>
                        {e.categoryName} · {formatDateAr(e.date)}
                      </span>
                      <Amount expense={e} />
                    </span>
                    {e.status === "cancelled" && (
                      <Badge variant="secondary">ملغى</Badge>
                    )}
                  </article>
                )}
              />
            )}
          </QueryState>
        </>
      )}

      {adding && box && (
        <ExpenseSheet
          cashboxId={box.cashboxId}
          currency={box.currency}
          today={box.today}
          onOpenChange={setAdding}
        />
      )}
      {editing && (
        <ExpenseSheet
          cashboxId={editing.cashboxId}
          currency={editing.currency}
          today={
            boxes.data?.find((b) => b.cashboxId === editing.cashboxId)?.today ??
            today
          }
          expense={editing}
          onOpenChange={(o) => !o && setEditing(null)}
        />
      )}
      {cancelling && (
        <CancelExpenseDialog
          expense={cancelling}
          onClose={() => setCancelling(null)}
        />
      )}
      {managing && <CategoriesSheet onOpenChange={setManaging} />}
    </div>
  );
}

function Amount({ expense: e }: { expense: ExpenseListItem }) {
  return (
    <MoneyText
      value={money(e.amountMinor, e.currency)}
      className={cn(
        "font-semibold text-foreground",
        e.status === "cancelled" &&
          "font-normal text-muted-foreground line-through",
      )}
    />
  );
}

/** What the whole filtered list comes to, cancelled ones left out. */
function Total({ data }: { data: ExpenseListResult }) {
  if (data.totals.length === 0) return null;
  return (
    <section
      aria-label="مجموع المصروفات"
      className="flex flex-wrap items-baseline gap-x-6 gap-y-1 rounded-xl bg-muted px-4 py-3"
    >
      <span className="text-small text-muted-foreground">مجموع المصروفات</span>
      {data.totals.map((t) => (
        <span key={t.currency} className="flex items-baseline gap-2">
          <MoneyText
            value={money(t.amountMinor, t.currency)}
            className="text-lead font-bold"
          />
          <span className="text-small text-muted-foreground">
            العدد: <span className="tabular">{t.count}</span>
          </span>
        </span>
      ))}
    </section>
  );
}

import { useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Badge } from "@/components/ui/badge";
import { DataTable } from "@/components/ui/data-table";
import { FilterSelect } from "@/components/ui/filter-select";
import { MoneyText } from "@/components/ui/money-text";
import { QueryState } from "@/components/ui/query-state";
import { EmptyState } from "@/components/ui/states";
import { SearchField, Toolbar } from "@/components/ui/toolbar";
import { PeriodPicker } from "@/features/reports/components/PeriodPicker";
import { useReportPeriod } from "@/features/reports/hooks/useReportPeriod";
import { useBranches, useJournal } from "@/hooks/queries";
import { useBranchMode } from "@/hooks/useBranchMode";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { formatDateAr } from "@/shared/dates";
import { journalEntryTypeLabels } from "@/shared/labels";
import { money } from "@/shared/money";
import { JournalEntryType, type JournalEntry } from "@/shared/schemas";
import { useListParams } from "../hooks/useListParams";
import { JournalEntrySheet } from "./JournalEntrySheet";

const TYPE_OPTIONS = JournalEntryType.options.map((t) => ({
  value: t,
  label: journalEntryTypeLabels[t],
}));

/**
 * «القيود اليومية»: every amount of the period in debit and credit, newest
 * first. The type filter tells fees collected from expenses. Nothing is
 * written here: an entry comes from its receipt or expense.
 */
export function JournalTab() {
  const { get, set, q, page, pageSize } = useListParams();
  const { picker, range } = useReportPeriod();
  const search = useDebouncedValue(q);
  const type = JournalEntryType.safeParse(get("type")).data;
  const { single } = useBranchMode();
  const branches = useBranches();
  const journal = useJournal(
    range && { page, pageSize, search: search || undefined, type, ...range },
  );
  const [open, setOpen] = useState<JournalEntry | null>(null);
  const isFiltered = q !== "" || type !== undefined;

  const columns = useMemo<ColumnDef<JournalEntry>[]>(
    () => [
      {
        id: "date",
        header: "التاريخ",
        cell: ({ row }) => (
          <span className="whitespace-nowrap">
            {formatDateAr(row.original.date)}
          </span>
        ),
      },
      {
        id: "number",
        header: "رقم القيد",
        enableHiding: false,
        cell: ({ row }) => (
          <button
            type="button"
            onClick={() => setOpen(row.original)}
            className="tabular rounded-sm font-medium whitespace-nowrap hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <bdi>{row.original.number}</bdi>
          </button>
        ),
      },
      {
        id: "type",
        header: "النوع",
        cell: ({ row }) => <TypeBadge type={row.original.type} />,
      },
      {
        id: "description",
        header: "البيان",
        cell: ({ row }) => (
          <span className="grid min-w-36">
            {row.original.description}
            {row.original.reference && (
              <bdi className="tabular text-caption whitespace-nowrap text-muted-foreground">
                {row.original.reference}
              </bdi>
            )}
          </span>
        ),
      },
      {
        id: "debit",
        header: "مدين",
        cell: ({ row }) => row.original.debit.name,
      },
      {
        id: "credit",
        header: "دائن",
        cell: ({ row }) => row.original.credit.name,
      },
      {
        id: "amount",
        header: "المبلغ",
        meta: { align: "end" },
        enableHiding: false,
        cell: ({ row }) => (
          <MoneyText
            value={money(row.original.amountMinor, row.original.currency)}
            className="font-semibold"
          />
        ),
      },
      ...(!single
        ? [
            {
              id: "branch",
              header: "الفرع",
              cell: ({ row }) =>
                branches.data?.find((b) => b.id === row.original.branchId)
                  ?.name ?? "—",
            } satisfies ColumnDef<JournalEntry>,
          ]
        : []),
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
          label="بحث في القيود"
          placeholder="رقم القيد أو الإيصال أو الاسم أو البيان"
          className="sm:w-80"
        />
        <FilterSelect
          label="نوع القيد"
          allLabel="كل الأنواع"
          value={type ?? null}
          onChange={(v) => set({ type: v })}
          options={TYPE_OPTIONS}
          className="sm:w-52"
        />
      </Toolbar>
      {range && (
        <QueryState query={journal}>
          {(data) => (
            <DataTable
              caption="القيود اليومية"
              columns={columns}
              data={data}
              getRowId={(e) => e.id}
              onPageChange={(p) => set({ page: String(p) })}
              onPageSizeChange={(s) => set({ size: String(s) })}
              enableColumnHiding
              isFetching={journal.isFetching}
              onRowClick={setOpen}
              empty={
                <EmptyState
                  title={
                    isFiltered ? "لا قيود مطابقة" : "لا قيود في هذه الفترة"
                  }
                  description="اختر فترة أوسع من أعلى الصفحة."
                />
              }
              renderMobileCard={(e) => (
                <button
                  type="button"
                  onClick={() => setOpen(e)}
                  className="grid w-full gap-1.5 rounded-xl border bg-card p-4 text-start"
                >
                  <span className="flex items-center justify-between gap-2">
                    <TypeBadge type={e.type} />
                    <MoneyText
                      value={money(e.amountMinor, e.currency)}
                      className="font-semibold"
                    />
                  </span>
                  <span className="break-words">{e.description}</span>
                  <span className="text-small text-muted-foreground">
                    مدين: {e.debit.name} · دائن: {e.credit.name}
                  </span>
                  <span className="flex flex-wrap justify-between gap-2 text-small text-muted-foreground">
                    <span>{formatDateAr(e.date)}</span>
                    <bdi className="tabular">{e.number}</bdi>
                  </span>
                </button>
              )}
            />
          )}
        </QueryState>
      )}
      {open && (
        <JournalEntrySheet
          // Another entry of the same source replaces this one in place.
          entry={open}
          onShow={setOpen}
          onOpenChange={(o) => !o && setOpen(null)}
        />
      )}
    </div>
  );
}

function TypeBadge({ type }: { type: JournalEntryType }) {
  return (
    <Badge variant={type === "fee_collection" ? "default" : "outline"}>
      {journalEntryTypeLabels[type]}
    </Badge>
  );
}

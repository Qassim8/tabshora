import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { EyeIcon, PrinterIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { DataTable } from "@/components/ui/data-table";
import { DateInput } from "@/components/ui/date-input";
import { Field } from "@/components/ui/form-field";
import { MoneyText } from "@/components/ui/money-text";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { PayerNumber } from "@/components/ui/payer-number";
import { QueryState } from "@/components/ui/query-state";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EmptyState } from "@/components/ui/states";
import { StatusBadge } from "@/components/ui/status-badge";
import { SearchField, Toolbar } from "@/components/ui/toolbar";
import { usePayments } from "@/hooks/queries";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useToday } from "@/hooks/useToday";
import { cn } from "@/lib/utils";
import { formatDateAr } from "@/shared/dates";
import { paymentMethodLabels, paymentStatusLabels } from "@/shared/labels";
import { money } from "@/shared/money";
import {
  IsoDate,
  PaymentMethod,
  PaymentStatus,
  type PaymentListItem,
  type PaymentListResult,
} from "@/shared/schemas";
import { ReceiptSheet } from "../components/ReceiptSheet";

const ALL = "__all__";
/** A date bound the user emptied on purpose (no bound), unlike a missing one (today). */
const ANY = "any";
const STATUSES: PaymentStatus[] = ["approved", "cancelled", "refunded"];

const methodText = (p: PaymentListItem) => {
  const m = [...new Set(p.methods)];
  return m.length > 1 ? "مختلط" : paymentMethodLabels[m[0] ?? "cash"];
};
const parsed = <T,>(
  schema: { safeParse: (v: unknown) => { success: boolean; data?: T } },
  v: string | null,
) => {
  const r = schema.safeParse(v);
  return r.success ? r.data : undefined;
};

/**
 * «الإيصالات»: every receipt the user may see, newest first, with the
 * period's total. Search and the dates stay in sight (today's receipts by
 * default; a search looks in every date unless dates were chosen); method,
 * employee and state are folded under «تصفية أكثر» (DEC-028). A row opens
 * the receipt (reprint, send, cancel).
 */
export default function PaymentsPage() {
  const [params, setParams] = useSearchParams();
  const today = useToday();
  const q = params.get("q") ?? "";
  const fromParam = params.get("from");
  const toParam = params.get("to");
  // No date chosen: today, or every date while searching.
  const datesDefault = fromParam === null && toParam === null;
  const bound = (v: string | null) =>
    v === null
      ? q !== "" && datesDefault
        ? undefined
        : today
      : v === ANY
        ? undefined
        : parsed<string>(IsoDate, v);
  const from = bound(fromParam);
  const to = bound(toParam);
  const status = parsed<PaymentStatus>(PaymentStatus, params.get("status"));
  const method = parsed<PaymentMethod>(PaymentMethod, params.get("method"));
  const receivedBy = params.get("by") ?? undefined;
  const page = Math.max(1, Number(params.get("page")) || 1);
  const pageSize = Math.min(200, Math.max(1, Number(params.get("size")) || 20));
  const search = useDebouncedValue(q);
  const [open, setOpen] = useState<{ id: string; print: boolean } | null>(null);

  const set = (patch: Record<string, string | null | undefined>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(patch)) {
          if (!v || v === ALL) next.delete(k);
          else next.set(k, v);
        }
        if (!("page" in patch)) next.delete("page");
        return next;
      },
      { replace: true },
    );

  const payments = usePayments({
    page,
    pageSize,
    search: search || undefined,
    from,
    to,
    status,
    method,
    receivedBy,
  });
  const moreFilters = [status, method, receivedBy].filter(Boolean).length;
  const isFiltered = q !== "" || !datesDefault || moreFilters > 0;

  const columns = useMemo<ColumnDef<PaymentListItem>[]>(
    () => [
      {
        id: "number",
        header: "رقم الإيصال",
        enableHiding: false,
        cell: ({ row }) => (
          <button
            type="button"
            onClick={() => setOpen({ id: row.original.id, print: false })}
            className="tabular rounded-sm font-medium hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <bdi>{row.original.number}</bdi>
          </button>
        ),
      },
      {
        id: "date",
        header: "التاريخ",
        cell: ({ row }) => formatDateAr(row.original.receivedOn),
      },
      {
        id: "payer",
        header: "ولي الأمر",
        cell: ({ row }) => (
          <Link
            to={`/families/${row.original.familyAccountId}`}
            className="grid hover:underline"
          >
            {row.original.payerName}
            <PayerNumber
              value={row.original.payerNumber}
              className="text-caption text-muted-foreground"
            />
          </Link>
        ),
      },
      {
        id: "amount",
        header: () => <span className="block text-end">المبلغ</span>,
        enableHiding: false,
        cell: ({ row }) => (
          <MoneyText
            value={row.original.total}
            className={cn(
              "block text-end font-medium",
              row.original.status === "cancelled" &&
                "text-muted-foreground line-through",
            )}
          />
        ),
      },
      {
        id: "method",
        header: "الطريقة",
        cell: ({ row }) => methodText(row.original),
      },
      {
        id: "by",
        header: "المستلم",
        cell: ({ row }) => row.original.receivedByName,
      },
      {
        id: "status",
        header: "الحالة",
        cell: ({ row }) => (
          <StatusBadge kind="payment" status={row.original.status} />
        ),
      },
    ],
    [],
  );

  return (
    <PageContainer>
      <PageHeader
        title="الإيصالات"
        description="كل الإيصالات مع مجموع الفترة. اضغط رقم الإيصال لعرضه أو طباعته أو إرساله."
      />
      <div className="grid gap-3">
        <Toolbar>
          <SearchField
            value={q}
            onChange={(v) => set({ q: v })}
            label="بحث في الإيصالات"
            placeholder="رقم الإيصال أو اسم ولي الأمر أو رقمه"
            className="sm:w-80"
          />
          {isFiltered && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                set({
                  q: null,
                  from: null,
                  to: null,
                  status: null,
                  method: null,
                  by: null,
                })
              }
            >
              مسح
            </Button>
          )}
        </Toolbar>
        <div className="grid grid-cols-2 gap-3 sm:max-w-xl">
          <Field label="من تاريخ">
            {(a11y) => (
              <DateInput
                {...a11y}
                value={from ?? null}
                onChange={(d) => set({ from: d ?? ANY })}
                max={to}
              />
            )}
          </Field>
          <Field label="إلى تاريخ">
            {(a11y) => (
              <DateInput
                {...a11y}
                value={to ?? null}
                onChange={(d) => set({ to: d ?? ANY })}
                min={from}
              />
            )}
          </Field>
        </div>
        {q !== "" && datesDefault && (
          <p className="text-small text-muted-foreground">
            يبحث في كل التواريخ.
          </p>
        )}
        <CollapsibleSection
          title="تصفية أكثر"
          description="طريقة الدفع والموظف وحالة الإيصال"
          badge={
            moreFilters > 0 ? (
              <span className="tabular">({moreFilters})</span>
            ) : undefined
          }
          defaultOpen={moreFilters > 0}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="طريقة الدفع">
              {(a11y) => (
                <Select
                  value={method ?? ALL}
                  onValueChange={(v) => set({ method: v })}
                >
                  <SelectTrigger {...a11y} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>الكل</SelectItem>
                    {PaymentMethod.options.map((m) => (
                      <SelectItem key={m} value={m}>
                        {paymentMethodLabels[m]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
            <Field label="الموظف">
              {(a11y) => (
                <Select
                  value={receivedBy ?? ALL}
                  onValueChange={(v) => set({ by: v })}
                >
                  <SelectTrigger {...a11y} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>الكل</SelectItem>
                    {(payments.data?.receivers ?? []).map((r) => (
                      <SelectItem key={r.id} value={r.id}>
                        {r.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
          </div>
          <div
            role="group"
            aria-label="حالة الإيصال"
            className="flex flex-wrap gap-2"
          >
            {[undefined, ...STATUSES].map((s) => {
              const on = status === s;
              return (
                <button
                  key={s ?? "all"}
                  type="button"
                  aria-pressed={on}
                  onClick={() => set({ status: s ?? null })}
                  className={cn(
                    "inline-flex h-11 items-center rounded-full border px-4 text-small font-medium transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none md:h-9",
                    on
                      ? "border-primary bg-primary text-primary-foreground"
                      : "bg-card hover:bg-accent",
                  )}
                >
                  {s ? paymentStatusLabels[s] : "الكل"}
                </button>
              );
            })}
          </div>
        </CollapsibleSection>
        {payments.data && <PeriodTotal data={payments.data} />}
        <QueryState query={payments}>
          {(data) => (
            <DataTable
              caption="الإيصالات"
              columns={columns}
              data={data}
              getRowId={(p) => p.id}
              onPageChange={(p) => set({ page: String(p) })}
              onPageSizeChange={(s) => set({ size: String(s) })}
              enableColumnHiding
              isFetching={payments.isFetching}
              onRowClick={(p) => setOpen({ id: p.id, print: false })}
              rowActions={() => [
                {
                  label: "عرض",
                  icon: <EyeIcon />,
                  onSelect: (p) => setOpen({ id: p.id, print: false }),
                },
                {
                  label: "طباعة",
                  icon: <PrinterIcon />,
                  onSelect: (p) => setOpen({ id: p.id, print: true }),
                },
              ]}
              empty={
                <EmptyState
                  title={
                    isFiltered ? "لا إيصالات مطابقة" : "لا إيصالات اليوم"
                  }
                  description={
                    isFiltered
                      ? "وسّع الفترة أو اختر «الكل»."
                      : "اختر «من تاريخ» أبكر لترى إيصالات الأيام السابقة."
                  }
                />
              }
              renderMobileCard={(p) => (
                <button
                  type="button"
                  onClick={() => setOpen({ id: p.id, print: false })}
                  className="grid w-full gap-1 rounded-xl border bg-card p-4 text-start"
                >
                  <span className="flex items-center justify-between gap-2">
                    <bdi className="tabular font-semibold">{p.number}</bdi>
                    <StatusBadge kind="payment" status={p.status} />
                  </span>
                  <span>{p.payerName}</span>
                  <PayerNumber
                    value={p.payerNumber}
                    className="text-small text-muted-foreground"
                  />
                  <span className="flex items-center justify-between gap-2 text-small text-muted-foreground">
                    <span>
                      {formatDateAr(p.receivedOn)} · {methodText(p)}
                    </span>
                    <MoneyText
                      value={p.total}
                      className="text-base font-semibold text-foreground"
                    />
                  </span>
                </button>
              )}
            />
          )}
        </QueryState>
      </div>
      {open && (
        <ReceiptSheet
          paymentId={open.id}
          autoPrint={open.print}
          onOpenChange={(o) => !o && setOpen(null)}
        />
      )}
    </PageContainer>
  );
}

/** The period's total (cancelled left out, refunds taken off). */
function PeriodTotal({ data }: { data: PaymentListResult }) {
  if (data.totals.length === 0) return null;
  return (
    <section
      aria-label="مجموع الفترة"
      className="flex flex-wrap items-baseline gap-x-6 gap-y-1 rounded-xl bg-muted px-4 py-3"
    >
      <span className="text-small text-muted-foreground">مجموع الفترة</span>
      {data.totals.map((t) => (
        <span key={t.currency} className="flex items-baseline gap-2">
          <MoneyText
            value={money(t.amountMinor, t.currency)}
            className="text-lead font-bold"
          />
          <span className="text-small text-muted-foreground">
            عدد الإيصالات: <span className="tabular">{t.count}</span>
          </span>
        </span>
      ))}
    </section>
  );
}

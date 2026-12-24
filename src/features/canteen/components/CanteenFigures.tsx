import { MoneyText } from "@/components/ui/money-text";
import { StatCard } from "@/components/ui/stat-card";
import { money } from "@/shared/money";
import type { CanteenTotals } from "@/shared/schemas";

/** Revenue (paper and coins), purchases and net of one currency. */
export function CanteenFigures({ totals: t }: { totals: CanteenTotals }) {
  const m = (amountMinor: number) => (
    <MoneyText value={money(amountMinor, t.currency)} />
  );
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      <StatCard
        label="إيراد المقصف"
        value={m(t.revenueMinor)}
        hint={
          <>
            الورق: {m(t.paperMinor)} · الحديد: {m(t.coinsMinor)}
          </>
        }
      />
      <StatCard
        label="مشتريات المقصف"
        value={m(t.purchasesMinor)}
        hint={`عدد الفواتير: ${t.purchaseCount}`}
      />
      <StatCard
        label="صافي المقصف"
        value={
          <MoneyText
            value={money(t.netMinor, t.currency)}
            className={t.netMinor < 0 ? "text-destructive" : undefined}
          />
        }
        hint="الإيراد ناقص المشتريات"
      />
    </div>
  );
}

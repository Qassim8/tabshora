import { MoneyText } from "@/components/ui/money-text";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDateAr } from "@/shared/dates";
import { money } from "@/shared/money";
import type { FamilyLogEntry } from "@/shared/schemas";

const kindLabels: Record<FamilyLogEntry["kind"], string> = {
  charge: "رسوم",
  charge_cancelled: "إلغاء رسوم",
  adjustment: "خصم / تعديل",
  payment: "دفعة",
  payment_cancelled: "إلغاء دفعة",
};

/** Everything that changed what the family owes, newest first. */
export function FamilyLog({ entries }: { entries: readonly FamilyLogEntry[] }) {
  if (entries.length === 0)
    return <p className="text-muted-foreground">لا حركات بعد.</p>;
  return (
    <div className="max-h-[32rem] overflow-auto rounded-lg border">
      <Table>
        <caption className="sr-only">سجل حركات الأسرة</caption>
        <TableHeader>
          <TableRow>
            <TableHead>التاريخ</TableHead>
            <TableHead>الحركة</TableHead>
            <TableHead>البيان</TableHead>
            <TableHead className="text-end">المبلغ</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {entries.map((e, i) => (
            <TableRow key={`${e.at}-${i}`}>
              <TableCell className="whitespace-nowrap">
                {formatDateAr(e.date)}
              </TableCell>
              <TableCell className="whitespace-nowrap">
                {kindLabels[e.kind]}
              </TableCell>
              <TableCell>
                <span className="grid">
                  <span>{e.description}</span>
                  {(e.studentName || e.reference) && (
                    <span className="text-caption text-muted-foreground">
                      {[e.studentName, e.reference].filter(Boolean).join(" · ")}
                    </span>
                  )}
                </span>
              </TableCell>
              <TableCell className="text-end">
                <MoneyText value={money(e.amountMinor, e.currency)} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

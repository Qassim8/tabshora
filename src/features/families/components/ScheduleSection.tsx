import { useState } from "react";
import { MoneyText } from "@/components/ui/money-text";
import { Notice } from "@/components/ui/notice";
import { PageSection } from "@/components/ui/page-section";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { WriteButton } from "@/components/ui/write-button";
import { formatDateAr } from "@/shared/dates";
import { money } from "@/shared/money";
import type { FamilySchedule, Id } from "@/shared/schemas";
import { EditScheduleSheet, RedistributeSheet } from "./ScheduleSheets";

/** The family's cumulative schedule in one currency (DEC-026). */
export function ScheduleSection({
  familyAccountId,
  academicYearId,
  data,
  canEdit,
  showCurrency,
}: {
  familyAccountId: Id;
  academicYearId: Id;
  data: FamilySchedule;
  canEdit: boolean;
  showCurrency: boolean;
}) {
  const [open, setOpen] = useState<"edit" | "redistribute" | null>(null);
  const cur = data.currency;
  const remaining = Math.max(0, data.netMinor - data.paidMinor);
  // Lines a discount or waiver left without an amount are not counted.
  const shown = data.lines.filter((l) => l.effectiveMinor > 0);
  const trimmed = data.lines.length - shown.length;
  const sheetProps = {
    familyAccountId,
    academicYearId,
    data,
    onOpenChange: (o: boolean) => !o && setOpen(null),
  };

  return (
    <PageSection
      title={showCurrency ? `جدول الدفعات (${cur})` : "جدول الدفعات"}
      description={
        data.schedule
          ? "تراكمي: المتأخر = ما استحق حتى اليوم مطروحاً منه ما دُفع."
          : "لا جدول: على الأسرة متبقٍ فقط، ولا يُحسب متأخر."
      }
      actions={
        canEdit ? (
          <div className="flex flex-wrap gap-2">
            {data.schedule && remaining > 0 && (
              <WriteButton
                variant="outline"
                size="sm"
                onClick={() => setOpen("redistribute")}
              >
                إعادة توزيع المتبقي
              </WriteButton>
            )}
            <WriteButton
              variant="outline"
              size="sm"
              onClick={() => setOpen("edit")}
            >
              {data.schedule ? "تعديل الجدول" : "إنشاء جدول"}
            </WriteButton>
          </div>
        ) : undefined
      }
    >
      <div className="grid gap-3">
        {shown.length > 0 && (
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>الدفعة</TableHead>
                  <TableHead>تاريخ الاستحقاق</TableHead>
                  <TableHead className="text-end">المبلغ</TableHead>
                  <TableHead className="text-end">المغطّى</TableHead>
                  <TableHead className="text-end">المتبقي</TableHead>
                  <TableHead>الحالة</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((l, i) => (
                  <TableRow key={`${l.dueDate}-${i}`}>
                    <TableCell className="font-medium">{l.label}</TableCell>
                    <TableCell>{formatDateAr(l.dueDate)}</TableCell>
                    <TableCell className="text-end">
                      <MoneyText value={money(l.effectiveMinor, cur)} />
                    </TableCell>
                    <TableCell className="text-end">
                      <MoneyText value={money(l.coveredMinor, cur)} />
                    </TableCell>
                    <TableCell className="text-end">
                      <MoneyText value={money(l.remainingMinor, cur)} />
                    </TableCell>
                    <TableCell>
                      <StatusBadge kind="scheduleLine" status={l.state} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        {trimmed > 0 && (
          <p className="text-small text-muted-foreground">
            دفعات لم يبقَ لها مبلغ بعد خصم أو إعفاء:{" "}
            <span className="tabular">{trimmed}</span>. لا تُحتسب، ويمكن حذفها من
            «تعديل الجدول».
          </p>
        )}
        {data.unscheduledMinor > 0 && data.schedule && (
          <Notice tone="warning" title="جزء غير مجدول">
            <p>
              <MoneyText value={money(data.unscheduledMinor, cur)} /> من صافي
              الرسوم لا يغطيه الجدول (رسوم أضيفت بعده). لا يدخل في المتأخر حتى
              يُعاد توزيعه.
            </p>
          </Notice>
        )}
      </div>
      {open === "edit" && <EditScheduleSheet {...sheetProps} />}
      {open === "redistribute" && <RedistributeSheet {...sheetProps} />}
    </PageSection>
  );
}

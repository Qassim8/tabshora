import { BadgePercentIcon, Undo2Icon, XCircleIcon } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { MoneyText } from "@/components/ui/money-text";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { adjustmentKindLabels } from "@/shared/labels";
import { money } from "@/shared/money";
import { isGrantedDiscount, liveAdjustments } from "@/shared/finance";
import type { ChargeAdjustment, ChargeView } from "@/shared/schemas";

/** Charges of one child (or the opening balances), with their actions. */
export function ChargesTable({
  charges,
  caption,
  onDiscount,
  onCancel,
  onCancelDiscount,
}: {
  charges: readonly ChargeView[];
  caption: string;
  onDiscount?: (v: ChargeView) => void;
  onCancel?: (v: ChargeView) => void;
  onCancelDiscount?: (v: ChargeView, discount: ChargeAdjustment) => void;
}) {
  const hasActions = onDiscount !== undefined || onCancel !== undefined;
  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table>
        <caption className="sr-only">{caption}</caption>
        <TableHeader>
          <TableRow>
            <TableHead>الرسوم</TableHead>
            <TableHead className="text-end">المبلغ</TableHead>
            <TableHead className="text-end">الخصومات</TableHead>
            <TableHead className="text-end">المطلوب</TableHead>
            <TableHead className="text-end">حصته من المدفوع</TableHead>
            <TableHead className="text-end">المتبقي</TableHead>
            <TableHead>الحالة</TableHead>
            {hasActions && (
              <TableHead>
                <span className="sr-only">إجراءات</span>
              </TableHead>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {charges.map((v) => {
            const cur = v.charge.currency;
            const cancelled = v.charge.lifecycle === "cancelled";
            const closed = cancelled || v.frozen;
            const live = liveAdjustments(v.adjustments);
            const adjustments = v.adjustments.reduce(
              (s, a) => s + a.amountMinor,
              0,
            );
            return (
              <TableRow
                key={v.charge.id}
                className={cancelled ? "text-muted-foreground" : undefined}
              >
                <TableCell>
                  <span className="grid">
                    <span
                      className={cancelled ? "line-through" : "font-medium"}
                    >
                      {v.charge.description}
                    </span>
                    {live.map((a) => (
                      <span
                        key={a.id}
                        className="flex items-center gap-1 text-caption text-muted-foreground"
                      >
                        {adjustmentKindLabels[a.kind]}
                        {onCancelDiscount && !closed && isGrantedDiscount(a) && (
                          <IconButton
                            size="icon-sm"
                            label={`إلغاء ${adjustmentKindLabels[a.kind]} على ${v.charge.description}`}
                            icon={<Undo2Icon />}
                            onClick={() => onCancelDiscount(v, a)}
                          />
                        )}
                      </span>
                    ))}
                    {v.frozen && !cancelled && (
                      <span className="text-caption text-muted-foreground">
                        قبل تغيير ولي الأمر الدافع
                      </span>
                    )}
                  </span>
                </TableCell>
                <TableCell className="text-end">
                  <MoneyText value={money(v.charge.amountMinor, cur)} />
                </TableCell>
                <TableCell className="text-end">
                  {adjustments === 0 ? (
                    "—"
                  ) : (
                    <MoneyText value={money(adjustments, cur)} />
                  )}
                </TableCell>
                <TableCell className="text-end">
                  <MoneyText value={money(v.netMinor, cur)} />
                </TableCell>
                <TableCell className="text-end">
                  <MoneyText value={money(v.paidMinor, cur)} />
                </TableCell>
                <TableCell className="text-end font-medium">
                  <MoneyText value={money(v.remainingMinor, cur)} />
                </TableCell>
                <TableCell>
                  <StatusBadge kind="charge" status={v.status} />
                </TableCell>
                {hasActions && (
                  <TableCell>
                    {!closed && (
                      <span className="flex gap-1">
                        {onDiscount && v.netMinor > 0 && (
                          <IconButton
                            size="icon-sm"
                            label={`خصم على ${v.charge.description}`}
                            icon={<BadgePercentIcon />}
                            onClick={() => onDiscount(v)}
                          />
                        )}
                        {onCancel && (
                          <IconButton
                            size="icon-sm"
                            label={`إلغاء ${v.charge.description}`}
                            icon={<XCircleIcon />}
                            onClick={() => onCancel(v)}
                          />
                        )}
                      </span>
                    )}
                  </TableCell>
                )}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

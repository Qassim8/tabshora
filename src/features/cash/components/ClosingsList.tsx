import { useState } from "react";
import { MoneyText } from "@/components/ui/money-text";
import { PageSection } from "@/components/ui/page-section";
import { Pagination } from "@/components/ui/pagination";
import { QueryState } from "@/components/ui/query-state";
import { useCashClosings } from "@/hooks/queries";
import { cn } from "@/lib/utils";
import { formatDateAr } from "@/shared/dates";
import { money } from "@/shared/money";
import type { CashDayClosingItem, Id, IsoDate } from "@/shared/schemas";

const differenceText = (c: CashDayClosingItem) =>
  c.differenceMinor === 0 ? "بلا فرق" : c.differenceMinor < 0 ? "عجز" : "زيادة";

/**
 * «الأيام المقفلة», newest first. A reopened closing stays in the list,
 * muted, with who reopened it and why (the reopen log).
 */
export function ClosingsList({
  cashboxId,
  selected,
  onOpen,
}: {
  cashboxId: Id;
  selected: IsoDate;
  onOpen: (date: IsoDate) => void;
}) {
  const [page, setPage] = useState(1);
  const closings = useCashClosings({ cashboxId, page, pageSize: 10 });
  return (
    <PageSection
      title="الأيام المقفلة"
      description="اضغط يوماً لعرض بيانه أو طباعته."
    >
      <QueryState
        query={closings}
        isEmpty={(d) => d.items.length === 0}
        emptyText="لم يُقفل أي يوم بعد"
      >
        {(d) => (
          <div className="grid gap-3">
            <ul className="grid divide-y">
              {d.items.map((c) => {
                const reopened = c.reopenedAt !== null;
                const cur = c.currency;
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => onOpen(c.date)}
                      aria-current={
                        !reopened && c.date === selected ? "date" : undefined
                      }
                      className={cn(
                        "grid w-full gap-1 rounded-lg px-2 py-3 text-start transition-colors hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
                        reopened && "text-muted-foreground",
                        !reopened && c.date === selected && "bg-muted",
                      )}
                    >
                      <span className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">
                          {formatDateAr(c.date)}
                        </span>
                        <span className="flex items-baseline gap-2">
                          <span className="text-small text-muted-foreground">
                            المعدود
                          </span>
                          <MoneyText
                            value={money(c.countedMinor, cur)}
                            className={cn(
                              "font-semibold",
                              reopened && "line-through",
                            )}
                          />
                        </span>
                      </span>
                      <span className="flex flex-wrap items-center justify-between gap-2 text-small text-muted-foreground">
                        {reopened ? (
                          <span>
                            أُعيد فتحه: {c.reopenReason} — {c.reopenedByName}
                          </span>
                        ) : (
                          <span>أقفله {c.closedByName}</span>
                        )}
                        <span
                          className={cn(
                            !reopened &&
                              c.differenceMinor !== 0 &&
                              "font-medium text-destructive",
                          )}
                        >
                          {differenceText(c)}
                          {c.differenceMinor !== 0 && (
                            <>
                              {" "}
                              <MoneyText
                                value={money(Math.abs(c.differenceMinor), cur)}
                              />
                            </>
                          )}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <Pagination
              page={d.page}
              pageSize={d.pageSize}
              total={d.total}
              onPageChange={setPage}
            />
          </div>
        )}
      </QueryState>
    </PageSection>
  );
}

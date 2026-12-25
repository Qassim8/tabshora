import { createContext, use, type ReactNode } from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import {
  DayButton,
  DayPicker,
  type ChevronProps,
  type DayButtonProps,
  type DayProps,
} from "react-day-picker";
import { ar } from "react-day-picker/locale/ar";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatDateAr, monthNameAr, weekdayAr } from "@/shared/dates";
import type { IsoDate, IsoMonth } from "@/shared/schemas";

/** What a day carries: its look, and the words a screen reader adds to the date. */
export type CalendarDay = {
  label: string;
  content?: ReactNode;
  className?: string;
  /** Shown but not pressable (a day off, a day to come). */
  disabled?: boolean;
};

/** The library speaks in local dates, the school in dates with no time. */
const toLocal = (date: IsoDate): Date => {
  const [y = 0, m = 1, d = 1] = date.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const two = (n: number) => String(n).padStart(2, "0");
const toIso = (d: Date): IsoDate =>
  `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;

const DayInfo = createContext<(date: IsoDate) => CalendarDay | null>(
  () => null,
);

const box =
  "relative isolate flex min-h-14 w-full flex-col items-center gap-0.5 rounded-lg border border-transparent p-1 text-center sm:min-h-20 sm:items-start sm:p-2 sm:text-start";

function DayBody({ date }: { date: Date }) {
  const info = use(DayInfo)(toIso(date));
  return (
    <>
      <span className="tabular text-small font-semibold">{date.getDate()}</span>
      {info?.content}
    </>
  );
}

/** A day that is only read. */
function ReadDay({ day, modifiers, ...td }: DayProps) {
  const info = use(DayInfo)(toIso(day.date));
  return (
    <td {...td}>
      {!modifiers.hidden && !day.outside && (
        <div
          className={cn(
            box,
            info?.className,
            modifiers.today && "border-primary",
          )}
        >
          <DayBody date={day.date} />
        </div>
      )}
    </td>
  );
}

/** A day that opens something. */
function PressDay({ className, ...props }: DayButtonProps) {
  const info = use(DayInfo)(toIso(props.day.date));
  return (
    <DayButton
      {...props}
      className={cn(
        className,
        box,
        "cursor-pointer transition-colors hover:border-primary focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-default disabled:border-transparent",
        info?.className,
        props.modifiers.today && "border-primary",
      )}
    >
      <DayBody date={props.day.date} />
    </DayButton>
  );
}

function Arrow({ orientation }: ChevronProps) {
  return orientation === "left" ? (
    <ChevronLeftIcon aria-hidden />
  ) : (
    <ChevronRightIcon aria-hidden />
  );
}

const arrow = cn(
  buttonVariants({ variant: "outline", size: "icon" }),
  "aria-disabled:pointer-events-none aria-disabled:opacity-50",
);

/**
 * A month as a calendar, Saturday first (react-day-picker, DEC-052). The page
 * says what each day carries (`day`); `onPick` makes the days pressable, with
 * the library's arrow keys. It goes no further than `from`–`to`.
 */
export function MonthCalendar({
  label,
  month,
  onMonth,
  from,
  to,
  today,
  day,
  onPick,
}: {
  label: string;
  month: IsoMonth;
  onMonth: (month: IsoMonth) => void;
  from: IsoDate;
  to: IsoDate;
  today: IsoDate;
  day: (date: IsoDate) => CalendarDay | null;
  onPick?: (date: IsoDate) => void;
}) {
  const labelOf = (date: Date) => {
    const iso = toIso(date);
    return [iso === today && "اليوم", formatDateAr(iso), day(iso)?.label]
      .filter(Boolean)
      .join("، ");
  };
  const caption = (date: Date) => monthNameAr(toIso(date).slice(0, 7), true);
  return (
    <DayInfo value={day}>
      <DayPicker
        aria-label={label}
        dir="rtl"
        locale={ar}
        weekStartsOn={6}
        navLayout="around"
        month={toLocal(`${month}-01`)}
        onMonthChange={(d) => onMonth(toIso(d).slice(0, 7))}
        startMonth={toLocal(from)}
        endMonth={toLocal(to)}
        today={toLocal(today)}
        disabled={(d) => {
          const iso = toIso(d);
          return iso < from || iso > to || (day(iso)?.disabled ?? false);
        }}
        onDayClick={
          onPick &&
          ((d, modifiers) => {
            if (!modifiers.disabled) onPick(toIso(d));
          })
        }
        components={{
          Chevron: Arrow,
          ...(onPick ? { DayButton: PressDay } : { Day: ReadDay }),
        }}
        formatters={{
          formatCaption: caption,
          formatWeekdayName: (d) => weekdayAr(toIso(d)),
        }}
        labels={{
          labelNext: () => "الشهر التالي",
          labelPrevious: () => "الشهر السابق",
          labelGrid: caption,
          labelWeekday: (d) => weekdayAr(toIso(d)),
          labelDayButton: labelOf,
          labelGridcell: labelOf,
        }}
        classNames={{
          root: "min-w-0",
          months: "min-w-0",
          month:
            "grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-y-3",
          month_caption: "text-center text-title font-semibold",
          button_previous: arrow,
          button_next: arrow,
          month_grid: "col-span-3 w-full table-fixed border-collapse",
          weekday:
            "pb-1 text-center text-[11px] font-medium text-muted-foreground sm:px-2 sm:text-start sm:text-small",
          day: "p-0.5 align-top",
          day_button: "",
          disabled: "opacity-60",
        }}
      />
    </DayInfo>
  );
}

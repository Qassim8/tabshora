import { useMemo, useState } from "react";
import {
  useController,
  useForm,
  useWatch,
  type Control,
} from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { FormField } from "@/components/ui/form-field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { QueryState } from "@/components/ui/query-state";
import { SheetPanel } from "@/components/ui/sheet";
import { StatusBadge } from "@/components/ui/status-badge";
import { Textarea } from "@/components/ui/textarea";
import { useAttendanceSheet, useSaveAttendance } from "@/hooks/queries";
import { useFormKey } from "@/hooks/useFormKey";
import { cn } from "@/lib/utils";
import { attendanceRate } from "@/shared/attendance";
import { formatDateAr } from "@/shared/dates";
import { attendanceStatusLabels } from "@/shared/labels";
import type {
  AttendanceSheet,
  AttendanceStatus,
  Id,
  IsoDate,
} from "@/shared/schemas";
import {
  STATUSES,
  attendanceSchema,
  attendanceValuesOf,
  countValues,
  sheetNeedsReason,
  toAttendanceInput,
  type AttendanceValues,
} from "../forms/attendance";
import { rateText } from "../lib/rate";

const titleOf = (s: AttendanceSheet) =>
  `حضور ${s.gradeName} — ${s.sectionName}`;

/** One section on one day: recorded, corrected, or only read. */
export function AttendanceSheetPanel({
  sectionId,
  date,
  onClose,
}: {
  sectionId: Id;
  date: IsoDate;
  onClose: () => void;
}) {
  const sheet = useAttendanceSheet(sectionId, date);
  if (sheet.data?.canSave)
    return <RecordForm sheet={sheet.data} onClose={onClose} />;
  return (
    <SheetPanel
      open
      onOpenChange={(o) => !o && onClose()}
      title={sheet.data ? titleOf(sheet.data) : "الحضور"}
      description={formatDateAr(date)}
    >
      <QueryState query={sheet}>{(s) => <ReadOnly sheet={s} />}</QueryState>
    </SheetPanel>
  );
}

function ReadOnly({ sheet }: { sheet: AttendanceSheet }) {
  return (
    <ul className="grid divide-y">
      {sheet.rows.map((r) => (
        <li
          key={r.enrollmentId}
          className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0"
        >
          <span className="grid gap-0.5">
            <span className="font-medium">{r.fullName}</span>
            {r.note && (
              <span className="text-small text-muted-foreground">{r.note}</span>
            )}
          </span>
          {r.status ? (
            <StatusBadge kind="attendance" status={r.status} />
          ) : (
            <span className="text-small text-muted-foreground">لم يُسجَّل</span>
          )}
        </li>
      ))}
    </ul>
  );
}

function RecordForm({
  sheet: opened,
  onClose,
}: {
  sheet: AttendanceSheet;
  onClose: () => void;
}) {
  // Kept as it was opened: its version is what the save is checked against.
  const [sheet] = useState(opened);
  const key = useFormKey();
  const save = useSaveAttendance();
  const needsReason = sheetNeedsReason(sheet);
  const schema = useMemo(() => attendanceSchema(needsReason), [needsReason]);
  const form = useForm<AttendanceValues>({
    resolver: zodResolver(schema),
    defaultValues: attendanceValuesOf(sheet),
  });
  const added = sheet.session && sheet.rows.some((r) => r.status === null);

  return (
    <FormSheet
      open
      onOpenChange={(o) => !o && onClose()}
      title={titleOf(sheet)}
      description={formatDateAr(sheet.date)}
      form={form}
      submitLabel={sheet.session ? "حفظ التعديل" : "حفظ الحضور"}
      onSubmit={async (v) => {
        await save.mutateAsync({ input: toAttendanceInput(sheet, v), key });
        toast.success(sheet.session ? "عُدّل الحضور" : "سُجّل الحضور");
        onClose();
      }}
    >
      <Summary control={form.control} />
      {added && (
        <Notice tone="warning">
          سُجّل في الشعبة طالب بعد حفظ هذا الكشف، وحالته هنا «حاضر» حتى تغيّرها.
        </Notice>
      )}
      <ul className="grid divide-y">
        {sheet.rows.map((r, i) => (
          <StudentRow
            key={r.enrollmentId}
            name={r.fullName}
            index={i}
            control={form.control}
          />
        ))}
      </ul>
      {needsReason && (
        <FormField
          control={form.control}
          name="editReason"
          label="سبب التعديل"
          required
          hint="هذا الحضور مسجَّل من يوم سابق، ويُحفظ السبب في سجل العمليات."
          render={({ field, a11y }) => (
            <Textarea {...field} {...a11y} rows={2} />
          )}
        />
      )}
    </FormSheet>
  );
}

/** How the section stands while it is being marked. */
function Summary({ control }: { control: Control<AttendanceValues> }) {
  const records = useWatch({ control, name: "records" });
  const counts = countValues(records.map((r) => r.status));
  return (
    <div
      aria-live="polite"
      className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-xl bg-primary-subtle p-4"
    >
      <span className="flex flex-wrap gap-x-4 gap-y-1 text-small">
        {STATUSES.map((s) => (
          <span key={s}>
            {attendanceStatusLabels[s]}: {counts[s]}
          </span>
        ))}
      </span>
      <span className="tabular text-title font-bold text-primary">
        {rateText(attendanceRate(counts))}
      </span>
    </div>
  );
}

const chosen: Record<AttendanceStatus, string> = {
  present: "has-checked:border-success has-checked:bg-success-subtle has-checked:text-success",
  late: "has-checked:border-warning has-checked:bg-warning-subtle has-checked:text-warning",
  absent:
    "has-checked:border-destructive has-checked:bg-destructive-subtle has-checked:text-destructive",
  excused: "has-checked:border-info has-checked:bg-info-subtle has-checked:text-info",
};

function StudentRow({
  name,
  index,
  control,
}: {
  name: string;
  index: number;
  control: Control<AttendanceValues>;
}) {
  const { field } = useController({ control, name: `records.${index}.status` });
  return (
    <li className="py-3 first:pt-0 last:pb-0">
      <fieldset className="grid gap-2">
        <legend className="mb-2 font-medium">{name}</legend>
        <div className="grid grid-cols-4 gap-1.5">
          {STATUSES.map((s) => (
            <label
              key={s}
              className={cn(
                "flex h-11 cursor-pointer items-center justify-center rounded-md border px-1 text-center text-small text-muted-foreground transition-colors hover:bg-muted has-checked:font-semibold has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50 md:h-9",
                chosen[s],
              )}
            >
              <input
                type="radio"
                className="sr-only"
                name={field.name}
                value={s}
                checked={field.value === s}
                onChange={() => field.onChange(s)}
                onBlur={field.onBlur}
              />
              {attendanceStatusLabels[s]}
            </label>
          ))}
        </div>
        {field.value !== "present" && (
          <FormField
            control={control}
            name={`records.${index}.note`}
            label={`ملاحظة عن ${name} (اختياري)`}
            render={({ field: note, a11y }) => (
              <Input {...note} {...a11y} autoComplete="off" />
            )}
          />
        )}
      </fieldset>
    </li>
  );
}

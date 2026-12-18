import { useEffect, useId, useState } from "react";
import { useFormContext, useWatch, type FieldErrors } from "react-hook-form";
import {
  CheckCircle2Icon,
  SearchIcon,
  UserPlusIcon,
  XIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { PhoneInput } from "@/components/ui/phone-input";
import { PhoneText } from "@/components/ui/phone-text";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useGuardianLookup } from "@/hooks/queries";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { guardianRelationLabels } from "@/shared/labels";
import { normalizePhone, phoneSearchDigits } from "@/shared/phone";
import { GuardianRelation, type GuardianLookup } from "@/shared/schemas";
import {
  blankGuardian,
  entriesFromLookup,
  MAX_GUARDIANS,
  type GuardianEntry,
} from "./guardianEntry";
import type { RegisterFormInput } from "./registerSchema";

const RelationSelect = ({
  value,
  onChange,
  ...a11y
}: {
  value: GuardianEntry["relation"];
  onChange: (v: GuardianEntry["relation"]) => void;
  id?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}) => (
  <Select
    value={value}
    onValueChange={(v) => {
      const parsed = GuardianRelation.safeParse(v);
      if (parsed.success) onChange(parsed.data);
    }}
  >
    <SelectTrigger {...a11y} className="w-full">
      <SelectValue />
    </SelectTrigger>
    <SelectContent>
      {GuardianRelation.options.map((r) => (
        <SelectItem key={r} value={r}>
          {guardianRelationLabels[r]}
        </SelectItem>
      ))}
    </SelectContent>
  </Select>
);

/**
 * Step 1 of registration (DEC-028): who is the guardian? Search by phone
 * first (or by name); a hit shows their children and continues with them,
 * no hit opens the new guardian's fields. A second guardian is optional.
 */
export function StepGuardian({ onContinue }: { onContinue: () => void }) {
  const {
    control,
    setValue,
    formState: { errors },
  } = useFormContext<RegisterFormInput>();
  const entries = useWatch({ control, name: "guardians" });
  const [byName, setByName] = useState(false);
  const [query, setQuery] = useState(() => entries[0]?.phone ?? "");
  const id = useId();
  const typed = useDebouncedValue(query.trim(), 350);
  const digits = phoneSearchDigits(typed);
  const searchable = byName ? typed.length >= 2 : digits.length >= 4;
  const lookup = useGuardianLookup(searchable ? typed : "");
  const hits = searchable ? (lookup.data ?? []) : [];
  const validPhone = !byName && normalizePhone(typed) !== null;
  const noHit =
    searchable && !lookup.isFetching && lookup.isSuccess && hits.length === 0;
  const first = entries[0];
  const chosen = first?.mode === "existing" ? entries : null;
  const isNew = first?.mode === "new";

  // No guardian has this number: open the new guardian's fields with it.
  useEffect(() => {
    if (!validPhone || !noHit) return;
    if (first?.mode === "new") {
      if (first.phone !== typed)
        setValue("guardians.0.phone", typed, { shouldDirty: true });
      return;
    }
    if (first === undefined)
      setValue("guardians", [blankGuardian(typed, "father", true)], {
        shouldDirty: true,
      });
  }, [validPhone, noHit, typed, first, setValue]);

  const choose = (hit: GuardianLookup) => {
    setValue("guardians", entriesFromLookup(hit), {
      shouldDirty: true,
      shouldValidate: true,
    });
    onContinue();
  };
  const clear = () => {
    setValue("guardians", [], { shouldDirty: true });
    setQuery("");
  };
  const addSecond = () =>
    setValue(
      "guardians",
      [
        ...entries,
        blankGuardian(
          "",
          first?.relation === "mother" ? "father" : "mother",
          false,
        ),
      ],
      { shouldDirty: true },
    );
  const removeAt = (i: number) =>
    setValue(
      "guardians",
      entries.filter((_, j) => j !== i),
      { shouldDirty: true },
    );

  const rootMessage = (errors.guardians as FieldErrors | undefined)?.message;
  const message =
    typeof rootMessage === "string"
      ? rootMessage
      : errors.guardians?.root?.message;

  /* ---------- chosen from the search ---------- */
  if (chosen && chosen.length > 0) {
    const payer = chosen.find((e) => e.isPayer);
    return (
      <div className="grid gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-primary/40 bg-primary/5 p-4">
          <div className="grid gap-1">
            <span className="flex items-center gap-2 font-semibold">
              <CheckCircle2Icon className="size-5 text-primary" aria-hidden />
              {payer?.fullName}
            </span>
            {payer && (
              <PhoneText
                value={payer.phone}
                className="text-small text-muted-foreground"
              />
            )}
            {chosen
              .filter((e) => !e.isPayer)
              .map((e) => (
                <span key={e.key} className="text-small text-muted-foreground">
                  ومعه {guardianRelationLabels[e.relation]}: {e.fullName}
                </span>
              ))}
            <span className="text-small">الدافع للرسوم: {payer?.fullName}</span>
          </div>
          <Button type="button" variant="outline" onClick={clear}>
            تغيير
          </Button>
        </div>
        <p className="text-small text-muted-foreground">
          اضغط «التالي» لإدخال بيانات الطالب.
        </p>
      </div>
    );
  }

  return (
    <div className="grid gap-5">
      <div className="grid gap-2">
        <label htmlFor={`${id}-q`} className="text-base font-medium">
          {byName ? "اسم ولي الأمر" : "رقم هاتف ولي الأمر"}
        </label>
        <div className="relative">
          <SearchIcon
            aria-hidden
            className="pointer-events-none absolute start-3 top-1/2 size-5 -translate-y-1/2 text-muted-foreground"
          />
          {byName ? (
            <Input
              id={`${id}-q`}
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="اكتب جزءاً من الاسم"
              className="h-12 ps-10 text-base"
            />
          ) : (
            <PhoneInput
              id={`${id}-q`}
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="مثل 0501234567"
              className="h-12 pe-10 text-base"
            />
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            setByName((b) => !b);
            setQuery("");
            if (isNew) setValue("guardians", [], { shouldDirty: true });
          }}
          className="justify-self-start rounded-sm text-small font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          {byName
            ? "البحث برقم الهاتف بدلاً من ذلك"
            : "البحث بالاسم بدلاً من ذلك"}
        </button>
      </div>

      {searchable && lookup.isPending && (
        <Skeleton className="h-28 rounded-xl" />
      )}

      {hits.length > 0 && (
        <ul className="grid gap-3" aria-label="أولياء الأمور المطابقون">
          {hits.map((h) => (
            <li
              key={h.guardian.id}
              className="grid gap-3 rounded-xl border bg-card p-4"
            >
              <div className="grid gap-0.5">
                <span className="font-semibold">
                  {h.guardian.fullName}
                  <span className="ms-2 text-small font-normal text-muted-foreground">
                    {guardianRelationLabels[h.relation]}
                  </span>
                </span>
                <PhoneText
                  value={h.guardian.phone}
                  className="text-small text-muted-foreground"
                />
              </div>
              {h.children.length > 0 && (
                <ul className="grid gap-1 text-small">
                  {h.children.map((c) => (
                    <li key={c.id}>
                      {c.fullName}
                      {c.gradeName && (
                        <span className="text-muted-foreground">
                          {" "}
                          ({c.gradeName})
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {h.payer && (
                <p className="text-small text-muted-foreground">
                  الدافع لرسوم أبنائه: {h.payer.fullName}
                </p>
              )}
              <Button
                type="button"
                className="h-11 justify-self-start sm:h-10"
                onClick={() => choose(h)}
              >
                متابعة مع {h.payer?.fullName ?? h.guardian.fullName}
              </Button>
            </li>
          ))}
        </ul>
      )}

      {noHit && byName && (
        <Notice tone="info" title="لا يوجد ولي أمر بهذا الاسم">
          ابحث برقم الهاتف لتسجيل ولي أمر جديد.
        </Notice>
      )}
      {noHit && !byName && !validPhone && digits.length >= 4 && (
        <p className="text-small text-muted-foreground">
          لا يوجد ولي أمر بهذا الرقم. أكمل كتابة الرقم لتسجيل ولي أمر جديد.
        </p>
      )}

      {isNew && (
        <section
          aria-labelledby={`${id}-new`}
          className="grid gap-4 rounded-xl border p-4"
        >
          <h3
            id={`${id}-new`}
            className="flex items-center gap-2 font-semibold"
          >
            <UserPlusIcon className="size-5" aria-hidden />
            ولي أمر جديد
          </h3>
          <p className="text-small text-muted-foreground">
            لا يوجد ولي أمر بالرقم <PhoneText value={first?.phone ?? ""} />.
            أدخل اسمه وصلته بالطالب.
          </p>
          <NewGuardianFields index={0} />
        </section>
      )}

      {isNew &&
        entries.slice(1).map((e, j) => (
          <section
            key={e.key}
            aria-label="ولي أمر آخر"
            className="grid gap-4 rounded-xl border border-dashed p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold">ولي أمر آخر (اختياري)</h3>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="إزالة ولي الأمر الآخر"
                onClick={() => removeAt(j + 1)}
              >
                <XIcon />
              </Button>
            </div>
            <NewGuardianFields index={j + 1} withPhone />
          </section>
        ))}

      {isNew && entries.length < Math.min(2, MAX_GUARDIANS) && (
        <Button
          type="button"
          variant="ghost"
          className="justify-self-start"
          onClick={addSecond}
        >
          <UserPlusIcon />
          إضافة ولي أمر آخر
        </Button>
      )}

      {message && (
        <p role="alert" className="text-small font-medium text-destructive">
          {message}
        </p>
      )}
    </div>
  );
}

function NewGuardianFields({
  index,
  withPhone = false,
}: {
  index: number;
  withPhone?: boolean;
}) {
  const { control } = useFormContext<RegisterFormInput>();
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <FormField
        control={control}
        name={`guardians.${index}.fullName`}
        label="اسم ولي الأمر الكامل"
        required
        render={({ field, a11y }) => (
          <Input {...field} {...a11y} autoFocus={index === 0} />
        )}
      />
      <FormField
        control={control}
        name={`guardians.${index}.relation`}
        label="صلته بالطالب"
        required
        render={({ field, a11y }) => (
          <RelationSelect
            {...a11y}
            value={field.value}
            onChange={field.onChange}
          />
        )}
      />
      {withPhone && (
        <FormField
          control={control}
          name={`guardians.${index}.phone`}
          label="رقم الهاتف"
          required
          render={({ field, a11y }) => <PhoneInput {...field} {...a11y} />}
        />
      )}
    </div>
  );
}

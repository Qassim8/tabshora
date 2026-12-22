import { useId, useState } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import { CheckCircle2Icon, SearchIcon, UserPlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { PhoneInput } from "@/components/ui/phone-input";
import { PhoneText } from "@/components/ui/phone-text";
import { Skeleton } from "@/components/ui/skeleton";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useGuardianLookup, useGuardianPhoneCheck } from "@/hooks/queries";
import { guardianRelationLabels } from "@/shared/labels";
import { normalizePhone, phoneSearchDigits } from "@/shared/phone";
import { RelationSelect } from "../forms/RelationSelect";
import type { FamilyFormInput } from "./familyForm";

const GUARDIAN = "guardian" as const;

/**
 * Step 1 (DEC-042): «ولي أمر جديد» first, with a phone that is checked as it is
 * typed; «ولي أمر مسجّل» second, found by name or phone. A phone that already
 * belongs to someone never goes on without a decision.
 */
export function FamilyGuardianStep() {
  const { control, setValue } = useFormContext<FamilyFormInput>();
  const g = useWatch({ control, name: GUARDIAN });
  const set = (patch: Partial<FamilyFormInput["guardian"]>) =>
    Object.entries(patch).forEach(([k, v]) =>
      setValue(`${GUARDIAN}.${k as "mode"}`, v as never, {
        shouldDirty: true,
      }),
    );
  return (
    <div className="grid gap-5">
      <div
        role="radiogroup"
        aria-label="نوع ولي الأمر"
        className="grid grid-cols-1 gap-2 sm:grid-cols-2"
      >
        <Button
          type="button"
          role="radio"
          aria-checked={g.mode === "new"}
          variant={g.mode === "new" ? "primary" : "outline"}
          className="h-12"
          onClick={() =>
            set({ mode: "new", guardianId: null, childrenCount: 0 })
          }
        >
          <UserPlusIcon />
          ولي أمر جديد
        </Button>
        <Button
          type="button"
          role="radio"
          aria-checked={g.mode === "existing"}
          variant={g.mode === "existing" ? "primary" : "outline"}
          className="h-12"
          onClick={() => set({ mode: "existing", confirmDuplicatePhone: false })}
        >
          <SearchIcon />
          ولي أمر مسجّل
        </Button>
      </div>
      {g.mode === "new" ? (
        <NewGuardian />
      ) : (
        <ExistingGuardian onPick={(patch) => set(patch)} />
      )}
    </div>
  );
}

function NewGuardian() {
  const { control, setValue, formState } = useFormContext<FamilyFormInput>();
  const g = useWatch({ control, name: GUARDIAN });
  const typed = useDebouncedValue(g.phone.trim(), 300);
  const valid = normalizePhone(typed) !== null;
  const check = useGuardianPhoneCheck(typed, valid);
  const found = valid && check.data?.exists === true ? check.data : null;
  const decided = g.confirmDuplicatePhone;
  const link = () => {
    if (!found?.guardian) return;
    setValue(
      GUARDIAN,
      {
        ...g,
        mode: "existing",
        guardianId: found.guardian.id,
        fullName: found.guardian.fullName,
        phone: found.guardian.phone,
        childrenCount: found.children.length,
        confirmDuplicatePhone: false,
      },
      { shouldDirty: true },
    );
  };
  const other = () =>
    setValue(`${GUARDIAN}.confirmDuplicatePhone`, true, { shouldDirty: true });
  const phoneError = (
    formState.errors.guardian as { confirmDuplicatePhone?: { message?: string } }
  )?.confirmDuplicatePhone?.message;

  return (
    <div className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          control={control}
          name="guardian.phone"
          label="رقم هاتف ولي الأمر"
          required
          render={({ field, a11y }) => (
            <PhoneInput
              {...field}
              {...a11y}
              autoFocus
              onChange={(e) => {
                field.onChange(e);
                // A different number starts the decision again.
                if (decided)
                  setValue(`${GUARDIAN}.confirmDuplicatePhone`, false);
              }}
              placeholder="مثل 0501234567"
            />
          )}
        />
        <FormField
          control={control}
          name="guardian.fullName"
          label="اسم ولي الأمر الكامل"
          required
          render={({ field, a11y }) => <Input {...field} {...a11y} />}
        />
        <FormField
          control={control}
          name="guardian.relation"
          label="صلته بالأبناء"
          required
          render={({ field, a11y }) => (
            <RelationSelect
              {...a11y}
              value={field.value}
              onChange={field.onChange}
            />
          )}
        />
      </div>

      {valid && check.isFetching && !found && <Skeleton className="h-24" />}

      {found && !decided && (
        <section
          aria-label="رقم مسجّل لولي أمر"
          className="grid gap-3 rounded-xl border border-warning/50 bg-warning/10 p-4"
        >
          {found.guardian ? (
            <>
              <p className="font-semibold">هذا الرقم مسجّل لولي أمر</p>
              <p>
                {found.guardian.fullName}
                <span className="text-muted-foreground">
                  {" — "}
                  {found.children.length > 0
                    ? `أبناؤه المسجّلون: ${found.children.length}`
                    : "لا أبناء مسجّلين بعد"}
                </span>
              </p>
              <p className="font-medium">هل تربط التسجيل بهذا الولي؟</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" className="h-11" onClick={link}>
                  نعم اربطه
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="h-11"
                  onClick={other}
                >
                  لا، رقم مختلف
                </Button>
              </div>
            </>
          ) : (
            <>
              <p className="font-semibold">
                هذا الرقم مسجّل لولي أمر خارج صلاحياتك
              </p>
              <p className="text-small text-muted-foreground">
                لا تظهر بياناته. إن كان هو نفسه فاطلب من المسؤول ربط الأبناء به.
              </p>
              <Button
                type="button"
                variant="outline"
                className="h-11 justify-self-start"
                onClick={other}
              >
                متابعة بالرقم نفسه
              </Button>
            </>
          )}
        </section>
      )}
      {found && decided && (
        <Notice tone="info" title="سيُسجَّل ولي أمر جديد بالرقم نفسه">
          اخترت أن الرقم يخص شخصاً مختلفاً. يمكنك تغيير الرقم أو الرجوع للربط
          بتعديله.
        </Notice>
      )}
      {phoneError && (
        <p role="alert" className="text-small font-medium text-destructive">
          {phoneError}
        </p>
      )}
    </div>
  );
}

function ExistingGuardian({
  onPick,
}: {
  onPick: (patch: Partial<FamilyFormInput["guardian"]>) => void;
}) {
  const { control } = useFormContext<FamilyFormInput>();
  const g = useWatch({ control, name: GUARDIAN });
  const id = useId();
  const [query, setQuery] = useState("");
  const typed = useDebouncedValue(query.trim(), 350);
  const digits = phoneSearchDigits(typed);
  const searchable = typed.length >= 2 || digits.length >= 4;
  const lookup = useGuardianLookup(searchable ? typed : "");
  const hits = searchable ? (lookup.data ?? []) : [];

  if (g.guardianId) {
    return (
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-primary/40 bg-primary/5 p-4">
        <div className="grid gap-1">
          <span className="flex items-center gap-2 font-semibold">
            <CheckCircle2Icon className="size-5 text-primary" aria-hidden />
            {g.fullName}
          </span>
          <PhoneText
            value={g.phone}
            className="text-small text-muted-foreground"
          />
          <span className="text-small text-muted-foreground">
            {g.childrenCount > 0
              ? `أبناؤه المسجّلون: ${g.childrenCount} — يُحسب الخصم على الجميع`
              : "لا أبناء مسجّلين بعد"}
          </span>
        </div>
        <Button
          type="button"
          variant="outline"
          className="h-11"
          onClick={() =>
            onPick({ guardianId: null, fullName: "", phone: "", childrenCount: 0 })
          }
        >
          تغيير
        </Button>
      </div>
    );
  }
  return (
    <div className="grid gap-3">
      <label htmlFor={`${id}-q`} className="text-base font-medium">
        ابحث باسم ولي الأمر أو رقم هاتفه
      </label>
      <div className="relative">
        <SearchIcon
          aria-hidden
          className="pointer-events-none absolute start-3 top-1/2 size-5 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          id={`${id}-q`}
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="اكتب جزءاً من الاسم أو الرقم"
          className="h-12 ps-10 text-base"
        />
      </div>
      {searchable && lookup.isPending && <Skeleton className="h-24" />}
      {searchable && lookup.isSuccess && hits.length === 0 && (
        <p className="text-small text-muted-foreground">
          لا يوجد ولي أمر بهذا البحث. اختر «ولي أمر جديد» لتسجيله.
        </p>
      )}
      <ul className="grid gap-3" aria-label="أولياء الأمور المطابقون">
        {hits.map((h) => {
          const payer = h.payer ?? {
            id: h.guardian.id,
            fullName: h.guardian.fullName,
            phone: h.guardian.phone,
          };
          return (
            <li
              key={h.guardian.id}
              className="grid gap-2 rounded-xl border bg-card p-4"
            >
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
              <span className="text-small">
                الأبناء المسجّلون: {h.children.length}
              </span>
              {h.payer && (
                <span className="text-small text-muted-foreground">
                  الدافع لرسوم أبنائه: {h.payer.fullName}
                </span>
              )}
              <Button
                type="button"
                className="h-11 justify-self-start"
                onClick={() =>
                  onPick({
                    mode: "existing",
                    guardianId: payer.id,
                    fullName: payer.fullName,
                    phone: payer.phone,
                    relation: h.relation,
                    childrenCount: h.children.length,
                  })
                }
              >
                متابعة مع {payer.fullName}
              </Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

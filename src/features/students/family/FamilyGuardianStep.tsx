import { useId, useState } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import {
  CheckCircle2Icon,
  SearchIcon,
  UserPlusIcon,
  XIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Notice } from "@/components/ui/notice";
import { PayerNumber } from "@/components/ui/payer-number";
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
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useGuardianLookup, useGuardianPhoneCheck } from "@/hooks/queries";
import {
  guardianRelationLabels,
  preferredContactLabels,
} from "@/shared/labels";
import { isSearchable } from "@/shared/payerNumber";
import { normalizePhone } from "@/shared/phone";
import { PreferredContact } from "@/shared/schemas";
import { RelationSelect } from "../forms/RelationSelect";
import {
  blankGuardian,
  type FamilyFormInput,
  type GuardianFormValues,
} from "./familyForm";

/** Which guardian of the form: the payer, or the optional other one. */
type Slot = "guardian" | "otherGuardian";
/** Both have the same shape, so the fields are typed as the payer's. */
const at = <K extends keyof GuardianFormValues>(slot: Slot, key: K) =>
  `${slot}.${key}` as `guardian.${K}`;

function useSlot(slot: Slot) {
  const form = useFormContext<FamilyFormInput>();
  const typed = slot as "guardian";
  const g = useWatch({ control: form.control, name: typed });
  const errors = form.formState.errors[typed];
  const set = (patch: Partial<GuardianFormValues>) => {
    Object.entries(patch).forEach(([k, v]) =>
      form.setValue(at(slot, k as "mode"), v as never, { shouldDirty: true }),
    );
    // What was wrong with the choice before is not wrong with this one.
    form.clearErrors([
      at(slot, "guardianId"),
      at(slot, "confirmDuplicatePhone"),
    ]);
  };
  return { form, g, errors, set };
}

/**
 * Step 1 (DEC-042): «ولي أمر جديد» first, with a phone that is checked as it is
 * typed; «ولي أمر مسجّل» second, found by name, phone or number. A phone that
 * already belongs to someone never goes on without a decision. Another guardian
 * of the same children can be added under it (DEC-053); the first one pays.
 */
export function FamilyGuardianStep() {
  const { control, setValue } = useFormContext<FamilyFormInput>();
  const first = useWatch({ control, name: "guardian.relation" });
  const hasOther = useWatch({ control, name: "otherGuardian" }) !== null;
  const setOther = (v: GuardianFormValues | null) =>
    setValue("otherGuardian", v, { shouldDirty: true });
  return (
    <div className="grid gap-6">
      <GuardianBlock slot="guardian" />
      {hasOther ? (
        <section
          aria-label="ولي أمر آخر"
          className="grid gap-4 rounded-xl border bg-muted/30 p-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="grid gap-0.5">
              <h3 className="font-semibold">ولي أمر آخر</h3>
              <p className="text-small text-muted-foreground">
                يُربط بكل الأبناء. الرسوم تبقى على ولي الأمر الأول.
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="حذف ولي الأمر الآخر"
              onClick={() => setOther(null)}
            >
              <XIcon />
            </Button>
          </div>
          <GuardianBlock slot="otherGuardian" />
        </section>
      ) : (
        <div className="grid justify-items-start gap-1.5">
          <Button
            type="button"
            variant="outline"
            className="h-12"
            onClick={() =>
              setOther(blankGuardian(first === "mother" ? "father" : "mother"))
            }
          >
            <UserPlusIcon />
            إضافة ولي أمر آخر
          </Button>
          <p className="text-small text-muted-foreground">
            اختياري، مثل الأم أو العم، للتواصل عند الحاجة.
          </p>
        </div>
      )}
    </div>
  );
}

function GuardianBlock({ slot }: { slot: Slot }) {
  const { g, set } = useSlot(slot);
  return (
    <div className="grid gap-5">
      <div
        role="radiogroup"
        aria-label={
          slot === "guardian" ? "نوع ولي الأمر" : "نوع ولي الأمر الآخر"
        }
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
          onClick={() =>
            set({ mode: "existing", confirmDuplicatePhone: false })
          }
        >
          <SearchIcon />
          ولي أمر مسجّل
        </Button>
      </div>
      {g.mode === "new" ? (
        <NewGuardian slot={slot} />
      ) : (
        <ExistingGuardian slot={slot} />
      )}
    </div>
  );
}

function NewGuardian({ slot }: { slot: Slot }) {
  const { form, g, errors, set } = useSlot(slot);
  const { control, setValue } = form;
  const typed = useDebouncedValue(g.phone.trim(), 300);
  const valid = normalizePhone(typed) !== null;
  const check = useGuardianPhoneCheck(typed, valid);
  const found = valid && check.data?.exists === true ? check.data : null;
  const decided = g.confirmDuplicatePhone;
  const link = () => {
    if (!found?.guardian) return;
    set({
      mode: "existing",
      guardianId: found.guardian.id,
      fullName: found.guardian.fullName,
      phone: found.guardian.phone,
      altPhone: "",
      childrenCount: found.children.length,
      confirmDuplicatePhone: false,
    });
  };
  const other = () => set({ confirmDuplicatePhone: true });
  const phoneError = errors?.confirmDuplicatePhone?.message;

  return (
    <div className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          control={control}
          name={at(slot, "phone")}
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
                if (decided) setValue(at(slot, "confirmDuplicatePhone"), false);
              }}
              placeholder="مثل 0501234567"
            />
          )}
        />
        <FormField
          control={control}
          name={at(slot, "fullName")}
          label="اسم ولي الأمر الكامل"
          required
          render={({ field, a11y }) => <Input {...field} {...a11y} />}
        />
        <FormField
          control={control}
          name={at(slot, "relation")}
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
        <FormField
          control={control}
          name={at(slot, "altPhone")}
          label="رقم هاتف آخر (اختياري)"
          render={({ field, a11y }) => <PhoneInput {...field} {...a11y} />}
        />
        <FormField
          control={control}
          name={at(slot, "preferredContact")}
          label="وسيلة التواصل المفضلة"
          render={({ field, a11y }) => (
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger {...a11y} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PreferredContact.options.map((o) => (
                  <SelectItem key={o} value={o}>
                    {preferredContactLabels[o]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
        {g.preferredContact === "email" && (
          <FormField
            control={control}
            name={at(slot, "email")}
            label="البريد الإلكتروني"
            required
            render={({ field, a11y }) => (
              <Input {...field} {...a11y} type="email" dir="ltr" />
            )}
          />
        )}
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

function ExistingGuardian({ slot }: { slot: Slot }) {
  const { g, errors, set } = useSlot(slot);
  const pays = slot === "guardian";
  const pickError = errors?.guardianId?.message && (
    <p role="alert" className="text-small font-medium text-destructive">
      {errors.guardianId.message}
    </p>
  );
  const id = useId();
  const [query, setQuery] = useState("");
  const typed = useDebouncedValue(query.trim(), 350);
  const searchable = isSearchable(typed);
  const lookup = useGuardianLookup(searchable ? typed : "");
  const hits = searchable ? (lookup.data ?? []) : [];

  if (g.guardianId) {
    return (
      <div className="grid gap-3">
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
                ? `أبناؤه المسجّلون: ${g.childrenCount}${pays ? " — يُحسب الخصم على الجميع" : ""}`
                : "لا أبناء مسجّلين بعد"}
            </span>
          </div>
          <Button
            type="button"
            variant="outline"
            className="h-11"
            onClick={() =>
              set({
                guardianId: null,
                fullName: "",
                phone: "",
                childrenCount: 0,
              })
            }
          >
            تغيير
          </Button>
        </div>
        {!pays && (
          <div className="grid gap-2 sm:max-w-xs">
            <Label htmlFor={`${id}-relation`}>صلته بالأبناء</Label>
            <RelationSelect
              id={`${id}-relation`}
              value={g.relation}
              onChange={(relation) => set({ relation })}
            />
          </div>
        )}
        {pickError}
      </div>
    );
  }
  return (
    <div className="grid gap-3">
      <label htmlFor={`${id}-q`} className="text-base font-medium">
        ابحث باسم ولي الأمر أو هاتفه أو رقمه في المدرسة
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
      {pickError}
      {searchable && lookup.isPending && <Skeleton className="h-24" />}
      {searchable && lookup.isSuccess && hits.length === 0 && (
        <p className="text-small text-muted-foreground">
          لا يوجد ولي أمر بهذا البحث. اختر «ولي أمر جديد» لتسجيله.
        </p>
      )}
      <ul className="grid gap-3" aria-label="أولياء الأمور المطابقون">
        {hits.map((h) => {
          // The fees join the children's payer; the other guardian is the one found.
          const chosen = (pays ? h.payer : null) ?? {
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
              <PayerNumber value={h.payerNumber} className="text-small" />
              <span className="text-small">
                الأبناء المسجّلون: {h.children.length}
              </span>
              {pays && h.payer && (
                <span className="text-small text-muted-foreground">
                  الدافع لرسوم أبنائه: {h.payer.fullName}
                </span>
              )}
              <Button
                type="button"
                className="h-11 justify-self-start"
                onClick={() =>
                  set({
                    mode: "existing",
                    guardianId: chosen.id,
                    fullName: chosen.fullName,
                    phone: chosen.phone,
                    relation: h.relation,
                    childrenCount: h.children.length,
                  })
                }
              >
                {pays ? "متابعة مع" : "اختيار"} {chosen.fullName}
              </Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

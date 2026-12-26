import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { LinkIcon, UserPlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";
import { Notice } from "@/components/ui/notice";
import { PhoneText } from "@/components/ui/phone-text";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useGuardianPhoneCheck, useGuardianSearch } from "@/hooks/queries";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { isSearchable } from "@/shared/payerNumber";
import { formatPhoneDisplay, normalizePhone } from "@/shared/phone";
import { PreferredContact, type Guardian } from "@/shared/schemas";
import { preferredContactLabels } from "@/shared/labels";
import { entryFromGuardian, newKey, type GuardianEntry } from "./guardianEntry";

const NewGuardianForm = z.object({
  fullName: z.string().trim().min(2, "اكتب اسم ولي الأمر"),
  phone: z
    .string()
    .trim()
    .refine(
      (v) => normalizePhone(v) !== null,
      "أدخل رقم هاتف صالحاً (مثل 0501234567)",
    ),
  altPhone: z
    .string()
    .trim()
    .refine(
      (v) => v === "" || normalizePhone(v) !== null,
      "الرقم البديل غير صالح",
    ),
  preferredContact: PreferredContact,
});
type NewGuardianValues = z.infer<typeof NewGuardianForm>;

const EMPTY: NewGuardianValues = {
  fullName: "",
  phone: "",
  altPhone: "",
  preferredContact: "whatsapp",
};

type GuardianPickerProps = {
  /** Called with a ready entry; the parent decides relation/payer defaults. */
  onAdd: (entry: GuardianEntry) => void;
  /** Guardians already in the list (cannot be added twice). */
  excludeIds: ReadonlySet<string>;
  /** Phones (E.164) already in the list as new guardians. */
  excludePhones?: ReadonlySet<string>;
  relationFor: (indexHint: "first" | "other") => GuardianEntry["relation"];
  isFirst: boolean;
  /**
   * Creating is the common case (adding a guardian from the profile), so it
   * is the first and default tab. The registration wizard searches first.
   */
  newFirst?: boolean;
  /** Existing = the first/payer decision is the parent's. */
  makePayer: boolean;
};

/**
 * Add a guardian: search an existing one by phone or name, or create a new
 * one. A phone that already belongs to a guardian is shown first, so the
 * same family is not entered twice (analysis doc §5.2).
 */
export function GuardianPicker({
  onAdd,
  excludeIds,
  excludePhones,
  relationFor,
  isFirst,
  newFirst = false,
  makePayer,
}: GuardianPickerProps) {
  const [mode, setMode] = useState<"existing" | "new">(
    newFirst ? "new" : "existing",
  );
  const newTab = (
    <TabsTrigger value="new">
      <UserPlusIcon />
      ولي أمر جديد
    </TabsTrigger>
  );
  const existingTab = (link: boolean) => (
    <TabsTrigger value="existing">
      <LinkIcon />
      {link ? "ربط ولي أمر مسجل" : "ولي أمر مسجل"}
    </TabsTrigger>
  );
  return (
    <div className="grid gap-4 rounded-xl border bg-muted/30 p-4">
      <Tabs
        value={mode}
        onValueChange={(v) => setMode(v === "new" ? "new" : "existing")}
      >
        <TabsList aria-label="طريقة إضافة ولي الأمر">
          {newFirst ? (
            <>
              {newTab}
              {existingTab(true)}
            </>
          ) : (
            <>
              {existingTab(false)}
              {newTab}
            </>
          )}
        </TabsList>
      </Tabs>
      {mode === "existing" ? (
        <ExistingGuardian
          excludeIds={excludeIds}
          onPick={(g, childrenCount) =>
            onAdd(
              entryFromGuardian(
                g,
                relationFor(isFirst ? "first" : "other"),
                makePayer,
                childrenCount,
              ),
            )
          }
        />
      ) : (
        <NewGuardian
          excludeIds={excludeIds}
          excludePhones={excludePhones}
          onLink={(g, childrenCount) =>
            onAdd(
              entryFromGuardian(
                g,
                relationFor(isFirst ? "first" : "other"),
                makePayer,
                childrenCount,
              ),
            )
          }
          onCreate={(values, confirmedDuplicate) =>
            onAdd({
              key: newKey(),
              mode: "new",
              guardianId: null,
              fullName: values.fullName,
              phone: values.phone,
              altPhone: values.altPhone,
              preferredContact: values.preferredContact,
              relation: relationFor(isFirst ? "first" : "other"),
              isPayer: makePayer,
              confirmDuplicatePhone: confirmedDuplicate,
              childrenCount: 0,
            })
          }
        />
      )}
    </div>
  );
}

function ExistingGuardian({
  excludeIds,
  onPick,
}: {
  excludeIds: ReadonlySet<string>;
  onPick: (g: Guardian, childrenCount: number) => void;
}) {
  const [search, setSearch] = useState("");
  const debounced = useDebouncedValue(search);
  const results = useGuardianSearch(debounced);
  const list = (results.data ?? []).filter((g) => !excludeIds.has(g.id));
  return (
    <div className="grid gap-2">
      <Combobox
        value={null}
        aria-label="ابحث عن ولي أمر"
        placeholder="ابحث بالاسم أو الهاتف أو رقم ولي الأمر…"
        searchPlaceholder="اكتب الاسم أو الهاتف أو رقم ولي الأمر"
        emptyText={
          !isSearchable(debounced)
            ? "اكتب حرفين على الأقل للبحث"
            : "لا يوجد ولي أمر مطابق. يمكنك إضافة ولي أمر جديد."
        }
        loading={results.isFetching}
        error={results.isError ? "تعذّر البحث" : null}
        onRetry={() => void results.refetch()}
        onSearchChange={setSearch}
        options={list.map((g) => ({
          value: g.id,
          label: g.fullName,
          description: formatPhoneDisplay(g.phone),
        }))}
        onChange={(id) => {
          const g = list.find((x) => x.id === id);
          if (g) onPick(g, 0);
        }}
      />
      <p className="text-caption text-muted-foreground">
        إن كان لولي الأمر أبناء مسجلون فسيظهرون بعد إضافته.
      </p>
    </div>
  );
}

function NewGuardian({
  excludeIds,
  excludePhones,
  onLink,
  onCreate,
}: {
  excludeIds: ReadonlySet<string>;
  excludePhones?: ReadonlySet<string>;
  onLink: (g: Guardian, childrenCount: number) => void;
  onCreate: (values: NewGuardianValues, confirmedDuplicate: boolean) => void;
}) {
  const form = useForm<NewGuardianValues>({
    resolver: zodResolver(NewGuardianForm),
    defaultValues: EMPTY,
  });
  const phone = useWatch({ control: form.control, name: "phone" });
  const debouncedPhone = useDebouncedValue(phone);
  const valid = normalizePhone(debouncedPhone) !== null;
  const check = useGuardianPhoneCheck(debouncedPhone, valid);
  // Confirmation belongs to one phone: typing another number resets it.
  const [confirmedFor, setConfirmedFor] = useState<string | null>(null);

  const result = valid && check.data?.exists ? check.data : null;
  const typedPhone = normalizePhone(phone);
  const confirmed = result !== null && confirmedFor === result.phone;
  const waiting = phone !== debouncedPhone || (valid && check.isFetching);
  const inList =
    typedPhone !== null && (excludePhones?.has(typedPhone) ?? false);

  const add = form.handleSubmit((values) => {
    if (waiting || inList) return;
    if (result && !confirmed) return;
    onCreate(values, confirmed);
    form.reset(EMPTY);
    setConfirmedFor(null);
  });

  return (
    <div
      className="grid gap-4"
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target instanceof HTMLInputElement) {
          e.preventDefault();
          void add();
        }
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          control={form.control}
          name="fullName"
          label="اسم ولي الأمر"
          required
          render={({ field, a11y }) => (
            <Input {...field} {...a11y} autoComplete="off" />
          )}
        />
        <FormField
          control={form.control}
          name="phone"
          label="رقم الهاتف"
          required
          hint="يُقبل 0501234567 أو +966501234567"
          render={({ field, a11y }) => <PhoneInput {...field} {...a11y} />}
        />
        <FormField
          control={form.control}
          name="altPhone"
          label="رقم بديل"
          render={({ field, a11y }) => <PhoneInput {...field} {...a11y} />}
        />
        <FormField
          control={form.control}
          name="preferredContact"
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
      </div>

      {inList && (
        <Notice tone="warning" title="هذا الرقم مضاف في القائمة بالفعل" />
      )}

      {result && !inList && (
        <Notice
          tone="warning"
          title={
            result.guardian
              ? "يوجد ولي أمر مسجل بهذا الرقم"
              : "هذا الرقم مسجل لولي أمر في فرع آخر"
          }
          actions={
            <>
              {result.guardian && !excludeIds.has(result.guardian.id) && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    if (!result.guardian) return;
                    onLink(result.guardian, result.children.length);
                    form.reset(EMPTY);
                  }}
                >
                  <LinkIcon />
                  ربط {result.guardian.fullName}
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant={confirmed ? "secondary" : "outline"}
                aria-pressed={confirmed}
                onClick={() => setConfirmedFor(result.phone)}
              >
                {confirmed ? "سيُنشأ كولي أمر جديد" : "متابعة كولي أمر جديد"}
              </Button>
            </>
          }
        >
          {result.guardian ? (
            <>
              <p>
                {result.guardian.fullName} —{" "}
                <PhoneText value={result.guardian.phone} />
              </p>
              {result.children.length > 0 && (
                <p className="text-muted-foreground">
                  الأبناء: {result.children.map((c) => c.fullName).join("، ")}
                </p>
              )}
              <p className="text-muted-foreground">
                الأفضل ربطه بدل إنشاء سجل مكرر. أنشئ سجلاً جديداً فقط إن كان الرقم
                مشتركاً بين شخصين.
              </p>
            </>
          ) : (
            <p className="text-muted-foreground">
              لا تظهر لك بياناته لأنه خارج صلاحياتك. استخدم رقماً آخر، أو تابع
              كولي أمر جديد إن كنت متأكداً أنه شخص مختلف.
            </p>
          )}
        </Notice>
      )}

      <div className="flex justify-end">
        <Button
          type="button"
          variant="secondary"
          onClick={() => void add()}
          disabled={waiting || inList || (result !== null && !confirmed)}
        >
          <UserPlusIcon />
          إضافة ولي الأمر
        </Button>
      </div>
    </div>
  );
}

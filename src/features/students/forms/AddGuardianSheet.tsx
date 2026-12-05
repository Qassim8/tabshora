import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { PhoneText } from "@/components/ui/phone-text";
import { SheetPanel, useRequestSheetClose } from "@/components/ui/sheet";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { WriteButton } from "@/components/ui/write-button";
import { useLinkGuardian } from "@/hooks/queries";
import { guardianRelationLabels } from "@/shared/labels";
import { normalizePhone } from "@/shared/phone";
import { GuardianRelation, type Id } from "@/shared/schemas";
import { GuardianPicker } from "./GuardianPicker";
import { toRegisterGuardian, type GuardianEntry } from "./guardianEntry";
import { PersonAvatar } from "../components/PersonAvatar";

type AddGuardianSheetProps = {
  studentId: Id;
  /** Guardians already linked to the student. */
  linkedIds: ReadonlySet<Id>;
  linkedPhones: ReadonlySet<string>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

function CancelButton() {
  const requestClose = useRequestSheetClose();
  return (
    <Button type="button" variant="ghost" onClick={requestClose}>
      إلغاء
    </Button>
  );
}

/** Link another guardian (existing or new) to a student who is already registered. */
export function AddGuardianSheet({
  studentId,
  linkedIds,
  linkedPhones,
  open,
  onOpenChange,
}: AddGuardianSheetProps) {
  // The picked guardian waits here until the user confirms the relation.
  const [entry, setEntry] = useState<GuardianEntry | null>(null);
  const [primary, setPrimary] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const link = useLinkGuardian();

  const close = (next: boolean) => {
    onOpenChange(next);
    if (!next) {
      setEntry(null);
      setPrimary(false);
      setError(null);
    }
  };

  const save = async () => {
    if (!entry) return;
    setError(null);
    const { guardian } = toRegisterGuardian(entry);
    try {
      await link.mutateAsync({
        studentId,
        input: {
          guardian,
          relation: entry.relation,
          isPrimaryContact: primary,
        },
      });
      toast.success("تم ربط ولي الأمر بالطالب");
      close(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر الربط");
    }
  };

  const excludeIds = new Set([
    ...linkedIds,
    ...(entry?.guardianId ? [entry.guardianId] : []),
  ]);
  const excludePhones = new Set([
    ...linkedPhones,
    ...(entry && normalizePhone(entry.phone)
      ? [normalizePhone(entry.phone) ?? ""]
      : []),
  ]);

  return (
    <SheetPanel
      open={open}
      onOpenChange={close}
      size="lg"
      title="ربط ولي أمر"
      description="الولي الجديد لا يصبح دافعاً للرسوم تلقائياً؛ غيّر الدافع بعد ذلك إن لزم."
      footer={
        <>
          <CancelButton />
          <WriteButton
            disabled={!entry || link.isPending}
            loading={link.isPending}
            onClick={() => void save()}
          >
            ربط ولي الأمر
          </WriteButton>
        </>
      }
    >
      <div className="grid gap-5">
        {entry ? (
          <div className="grid gap-4 rounded-xl border bg-card p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <PersonAvatar name={entry.fullName} />
                <div className="grid">
                  <span className="font-medium">{entry.fullName}</span>
                  <PhoneText
                    value={entry.phone}
                    className="text-caption text-muted-foreground"
                  />
                </div>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setEntry(null)}>
                تغيير
              </Button>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="add-guardian-relation">صلة القرابة</Label>
              <Select
                value={entry.relation}
                onValueChange={(v) => {
                  const relation = GuardianRelation.safeParse(v);
                  if (relation.success)
                    setEntry({ ...entry, relation: relation.data });
                }}
              >
                <SelectTrigger
                  id="add-guardian-relation"
                  className="w-full sm:w-64"
                >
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
            </div>
            <div className="flex items-center gap-2">
              <Checkbox
                id="add-guardian-primary"
                checked={primary}
                onCheckedChange={(c) => setPrimary(c === true)}
              />
              <Label htmlFor="add-guardian-primary">
                جهة الاتصال الأساسية للطالب
              </Label>
            </div>
          </div>
        ) : (
          <GuardianPicker
            excludeIds={excludeIds}
            excludePhones={excludePhones}
            isFirst={false}
            newFirst
            makePayer={false}
            relationFor={() => "mother"}
            onAdd={setEntry}
          />
        )}
        {error && (
          <Notice tone="danger" title="تعذّر الربط">
            <p>{error}</p>
          </Notice>
        )}
      </div>
    </SheetPanel>
  );
}

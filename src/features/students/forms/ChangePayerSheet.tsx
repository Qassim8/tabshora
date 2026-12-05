import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { PhoneText } from "@/components/ui/phone-text";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { SheetPanel, useRequestSheetClose } from "@/components/ui/sheet";
import { WriteButton } from "@/components/ui/write-button";
import { useSetPayer } from "@/hooks/queries";
import { guardianRelationLabels } from "@/shared/labels";
import type { Guardian, Id, StudentGuardian } from "@/shared/schemas";

type ChangePayerSheetProps = {
  studentId: Id;
  guardians: readonly { link: StudentGuardian; guardian: Guardian }[];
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

/** Pick the one guardian who pays the fees. */
export function ChangePayerSheet({
  studentId,
  guardians,
  open,
  onOpenChange,
}: ChangePayerSheetProps) {
  const current = guardians.find((g) => g.link.isPayer)?.guardian.id ?? null;
  const [choice, setChoice] = useState<Id | null>(null);
  const [error, setError] = useState<string | null>(null);
  const setPayer = useSetPayer();
  const selected = choice ?? current;

  const close = (next: boolean) => {
    onOpenChange(next);
    if (!next) {
      setChoice(null);
      setError(null);
    }
  };

  return (
    <SheetPanel
      open={open}
      onOpenChange={close}
      size="md"
      title="تغيير الدافع للرسوم"
      description="الدافع هو ولي الأمر المسؤول عن سداد رسوم الطالب. يوجد دافع واحد فقط."
      footer={
        <>
          <CancelButton />
          <WriteButton
            disabled={
              selected === null || selected === current || setPayer.isPending
            }
            loading={setPayer.isPending}
            onClick={async () => {
              if (!selected) return;
              setError(null);
              try {
                await setPayer.mutateAsync({ studentId, guardianId: selected });
                toast.success("تم تغيير الدافع للرسوم");
                close(false);
              } catch (e) {
                setError(e instanceof Error ? e.message : "تعذّر التغيير");
              }
            }}
          >
            حفظ الدافع
          </WriteButton>
        </>
      }
    >
      <div className="grid gap-4">
        <RadioGroup
          value={selected ?? ""}
          onValueChange={setChoice}
          aria-label="الدافع للرسوم"
        >
          {guardians.map(({ link, guardian }) => (
            <div
              key={guardian.id}
              className="flex items-center gap-3 rounded-lg border bg-card p-3"
            >
              <RadioGroupItem value={guardian.id} id={`payer-${guardian.id}`} />
              <Label
                htmlFor={`payer-${guardian.id}`}
                className="grid flex-1 gap-0.5 font-normal"
              >
                <span className="font-medium">{guardian.fullName}</span>
                <span className="text-caption text-muted-foreground">
                  {guardianRelationLabels[link.relation]} ·{" "}
                  <PhoneText value={guardian.phone} />
                </span>
              </Label>
            </div>
          ))}
        </RadioGroup>
        {error && (
          <Notice tone="danger" title="تعذّر التغيير">
            <p>{error}</p>
          </Notice>
        )}
      </div>
    </SheetPanel>
  );
}

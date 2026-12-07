import { useState } from "react";
import { ArchiveIcon, PencilIcon, PlusIcon } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { IconButton } from "@/components/ui/icon-button";
import { MoneyText } from "@/components/ui/money-text";
import { PageSection } from "@/components/ui/page-section";
import { EmptyState } from "@/components/ui/states";
import { WriteButton } from "@/components/ui/write-button";
import { useArchiveDiscountPreset } from "@/hooks/queries";
import { adjustmentKindLabels } from "@/shared/labels";
import { money } from "@/shared/money";
import type { CurrencyCode, DiscountPreset } from "@/shared/schemas";
import { DiscountPresetSheet } from "../forms/DiscountPresetSheet";

const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "تعذّر تنفيذ العملية";

/** Ready-made discounts (sibling, staff children, scholarships…). */
export function PresetsSection({
  presets,
  currencies,
  canEdit,
}: {
  presets: DiscountPreset[];
  currencies: CurrencyCode[];
  canEdit: boolean;
}) {
  const [editing, setEditing] = useState<DiscountPreset | "new" | null>(null);
  const [archiving, setArchiving] = useState<DiscountPreset | null>(null);
  const archive = useArchiveDiscountPreset();
  const active = presets.filter((p) => p.archivedAt === null);

  return (
    <PageSection
      title="الخصومات الجاهزة"
      description="تملأ نوع الخصم وقيمته بضغطة. خصومات الإخوة تظهر اقتراحاً عند التسجيل ولا تُطبَّق وحدها."
      actions={
        canEdit && (
          <WriteButton schoolWide onClick={() => setEditing("new")}>
            <PlusIcon />
            خصم جديد
          </WriteButton>
        )
      }
    >
      {active.length === 0 ? (
        <EmptyState
          title="لا خصومات جاهزة"
          description="يمكن منح أي خصم يدوياً من صفحة ولي الأمر. أضف هنا ما يتكرر كخصم الإخوة."
        />
      ) : (
        <ul className="grid gap-2">
          {active.map((p) => (
            <li
              key={p.id}
              className="flex min-w-0 items-center gap-3 rounded-lg border p-3"
            >
              <span className="grid min-w-0 flex-1 gap-0.5">
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-medium">{p.name}</span>
                  <span className="text-small font-medium">
                    {p.type === "percent" ? (
                      <bdi className="tabular">{p.value}%</bdi>
                    ) : (
                      <MoneyText value={money(p.value, p.currency ?? "")} />
                    )}
                  </span>
                </span>
                <span className="text-small text-muted-foreground">
                  {adjustmentKindLabels[p.kind]}
                  {p.siblingOrderAtLeast !== null &&
                    `، يُقترح من الابن رقم ${p.siblingOrderAtLeast}`}
                </span>
              </span>
              {canEdit && (
                <>
                  <IconButton
                    size="icon-sm"
                    label={`تعديل ${p.name}`}
                    icon={<PencilIcon />}
                    onClick={() => setEditing(p)}
                  />
                  <IconButton
                    size="icon-sm"
                    label={`أرشفة ${p.name}`}
                    icon={<ArchiveIcon />}
                    onClick={() => setArchiving(p)}
                  />
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <DiscountPresetSheet
          preset={editing === "new" ? null : editing}
          currencies={currencies}
          onOpenChange={(o) => !o && setEditing(null)}
        />
      )}
      <ConfirmDialog
        open={archiving !== null}
        onOpenChange={(o) => !o && setArchiving(null)}
        title={archiving ? `أرشفة ${archiving.name}؟` : ""}
        description="لا يظهر في الاقتراحات ولا في قائمة الخصومات بعد الآن. الخصومات الممنوحة به تبقى كما هي."
        confirmLabel="أرشفة"
        tone="destructive"
        onConfirm={async () => {
          if (!archiving) return;
          try {
            await archive.mutateAsync(archiving.id);
            toast.success("تمت أرشفة الخصم الجاهز");
            setArchiving(null);
          } catch (e) {
            toast.error(errorText(e));
          }
        }}
      />
    </PageSection>
  );
}

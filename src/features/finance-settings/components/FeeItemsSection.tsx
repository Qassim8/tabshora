import { useState } from "react";
import { ArchiveIcon, PencilIcon, PlusIcon } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { IconButton } from "@/components/ui/icon-button";
import { PageSection } from "@/components/ui/page-section";
import { EmptyState } from "@/components/ui/states";
import { WriteButton } from "@/components/ui/write-button";
import { useArchiveFeeItem } from "@/hooks/queries";
import { feeItemKindLabels } from "@/shared/labels";
import type { FeeItem } from "@/shared/schemas";
import { FeeItemSheet } from "../forms/FeeItemSheet";

const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "تعذّر تنفيذ العملية";

/** The school's fee items: what a student can be charged for. */
export function FeeItemsSection({
  items,
  canEdit,
}: {
  items: FeeItem[];
  canEdit: boolean;
}) {
  const [editing, setEditing] = useState<FeeItem | "new" | null>(null);
  const [archiving, setArchiving] = useState<FeeItem | null>(null);
  const archive = useArchiveFeeItem();
  const active = items.filter((i) => i.archivedAt === null);

  return (
    <PageSection
      title="أنواع الرسوم"
      description="ما يمكن أن يُطلب من الطالب. سعر كل صف في «أسعار الصفوف»."
      actions={
        canEdit && (
          <WriteButton schoolWide onClick={() => setEditing("new")}>
            <PlusIcon />
            نوع رسوم جديد
          </WriteButton>
        )
      }
    >
      {active.length === 0 ? (
        <EmptyState
          title="لا بنود رسوم بعد"
          description="أضف «الرسوم الدراسية» أولاً، ثم ما تحتاجه من بنود (التسجيل، الكتب، الزي…)."
        />
      ) : (
        <ul className="grid gap-2">
          {active.map((item) => (
            <li
              key={item.id}
              className="flex min-w-0 items-center gap-3 rounded-lg border p-3"
            >
              <span className="grid min-w-0 flex-1 gap-0.5">
                <span className="truncate font-medium">{item.name}</span>
                <span className="text-small text-muted-foreground">
                  {feeItemKindLabels[item.kind]}
                </span>
              </span>
              {canEdit && (
                <>
                  <IconButton
                    size="icon-sm"
                    label={`تعديل ${item.name}`}
                    icon={<PencilIcon />}
                    onClick={() => setEditing(item)}
                  />
                  <IconButton
                    size="icon-sm"
                    label={`أرشفة ${item.name}`}
                    icon={<ArchiveIcon />}
                    onClick={() => setArchiving(item)}
                  />
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <FeeItemSheet
          item={editing === "new" ? null : editing}
          onOpenChange={(o) => !o && setEditing(null)}
        />
      )}
      <ConfirmDialog
        open={archiving !== null}
        onOpenChange={(o) => !o && setArchiving(null)}
        title={archiving ? `أرشفة ${archiving.name}؟` : ""}
        description="يختفي نوع الرسوم من أسعار الصفوف ومن رسوم الطلاب الجدد. الرسوم المسجلة به تبقى كما هي."
        confirmLabel="أرشفة"
        tone="destructive"
        onConfirm={async () => {
          if (!archiving) return;
          try {
            await archive.mutateAsync(archiving.id);
            toast.success("تمت أرشفة نوع الرسوم");
            setArchiving(null);
          } catch (e) {
            toast.error(errorText(e));
          }
        }}
      />
    </PageSection>
  );
}

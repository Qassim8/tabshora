import { useState } from "react";
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  Building2Icon,
  MoreVerticalIcon,
  PencilIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { IconButton } from "@/components/ui/icon-button";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { PhoneText } from "@/components/ui/phone-text";
import { QueryState } from "@/components/ui/query-state";
import { EmptyState } from "@/components/ui/states";
import { usePermission } from "@/auth/usePermission";
import {
  useAllBranches,
  useArchiveBranch,
  useRestoreBranch,
} from "@/hooks/queries";
import { genderPolicyLabels } from "@/shared/labels";
import type { BranchAdminItem } from "@/shared/schemas";
import { BranchSheet } from "../forms/BranchSheet";

type Editing = { branch: BranchAdminItem | null } | null;

export default function BranchesPage() {
  const branches = useAllBranches();
  const canCreate = usePermission("create", "branches");
  const canUpdate = usePermission("update", "branches");
  const archive = useArchiveBranch();
  const restore = useRestoreBranch();
  const [editing, setEditing] = useState<Editing>(null);
  const [archiving, setArchiving] = useState<BranchAdminItem | null>(null);

  return (
    <PageContainer>
      <PageHeader
        title="الفروع"
        description="فروع المدرسة ورمز كل فرع وسياسته. يظهر الفرع المؤرشف في قائمة منفصلة وتبقى سجلاته."
        createAction={
          canCreate
            ? {
                label: "إضافة فرع",
                onClick: () => setEditing({ branch: null }),
                schoolWide: true,
              }
            : undefined
        }
      />
      <QueryState
        query={branches}
        isEmpty={(list) => list.length === 0}
        empty={
          <EmptyState
            icon={<Building2Icon />}
            title="لا توجد فروع بعد"
            description={
              canCreate
                ? "أضف الفرع الأول لتبدأ: اسمه ورمزه وسياسة الجنس فيه."
                : "لم تُضف فروع بعد. اطلب من مالك المدرسة إضافتها."
            }
            action={
              canCreate && (
                <Button onClick={() => setEditing({ branch: null })}>
                  إضافة الفرع الأول
                </Button>
              )
            }
          />
        }
      >
        {(list) => {
          const active = list.filter((b) => b.archivedAt === null);
          const archived = list.filter((b) => b.archivedAt !== null);
          return (
            <>
              <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {active.map((b) => (
                  <BranchCard
                    key={b.id}
                    branch={b}
                    actions={
                      canUpdate && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <IconButton
                              label={`خيارات ${b.name}`}
                              icon={<MoreVerticalIcon />}
                            />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem
                              onSelect={() => setEditing({ branch: b })}
                            >
                              <PencilIcon />
                              تعديل
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => setArchiving(b)}>
                              <ArchiveIcon />
                              أرشفة
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )
                    }
                  />
                ))}
              </ul>
              {archived.length > 0 && (
                <CollapsibleSection
                  title="الفروع المؤرشفة"
                  badge={<span className="tabular">{archived.length}</span>}
                  description="لا تظهر في محدد الفرع. سجلاتها محفوظة ويمكن استعادتها."
                >
                  <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                    {archived.map((b) => (
                      <BranchCard
                        key={b.id}
                        branch={b}
                        actions={
                          canUpdate && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                void restore
                                  .mutateAsync(b.id)
                                  .then(() =>
                                    toast.success(`تمت استعادة ${b.name}`),
                                  )
                                  .catch((e: unknown) =>
                                    toast.error(
                                      e instanceof Error
                                        ? e.message
                                        : "تعذّرت الاستعادة",
                                    ),
                                  )
                              }
                            >
                              <ArchiveRestoreIcon />
                              استعادة
                            </Button>
                          )
                        }
                      />
                    ))}
                  </ul>
                </CollapsibleSection>
              )}
            </>
          );
        }}
      </QueryState>

      {editing && (
        <BranchSheet
          key={editing.branch?.id ?? "new"}
          branch={editing.branch}
          open
          onOpenChange={(open) => !open && setEditing(null)}
        />
      )}
      <ConfirmDialog
        open={archiving !== null}
        onOpenChange={(open) => !open && setArchiving(null)}
        title={`أرشفة ${archiving?.name ?? ""}؟`}
        description={
          archiving && archiving.activeEnrollments > 0 ? (
            <>
              في الفرع تسجيلات نشطة في العام الحالي (العدد:{" "}
              <span className="tabular">{archiving.activeEnrollments}</span>).
              سيرفض النظام الأرشفة حتى تُنقل أو تنتهي.
            </>
          ) : (
            "يختفي الفرع من محدد الفرع وتبقى سجلاته، ويمكنك استعادته لاحقاً."
          )
        }
        confirmLabel="أرشفة الفرع"
        tone="destructive"
        onConfirm={async () => {
          if (!archiving) return;
          try {
            await archive.mutateAsync(archiving.id);
            toast.success(`تمت أرشفة ${archiving.name}`);
          } catch (e) {
            toast.error(e instanceof Error ? e.message : "تعذّرت الأرشفة");
            throw e;
          }
        }}
      />
    </PageContainer>
  );
}

function BranchCard({
  branch: b,
  actions,
}: {
  branch: BranchAdminItem;
  actions: React.ReactNode;
}) {
  return (
    <li className="grid content-start gap-3 rounded-xl border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="grid min-w-0 gap-1">
          <h2 className="truncate text-lead font-semibold">{b.name}</h2>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="neutral" dir="ltr" className="tabular">
              {b.code}
            </Badge>
            <Badge variant="brand">{genderPolicyLabels[b.genderPolicy]}</Badge>
            {b.operatingCurrency && (
              <Badge variant="info" dir="ltr">
                {b.operatingCurrency}
              </Badge>
            )}
            {b.archivedAt && <Badge variant="neutral">مؤرشف</Badge>}
          </div>
        </div>
        {actions}
      </div>
      <dl className="grid gap-1 text-small text-muted-foreground">
        {b.address && <div>{b.address}</div>}
        {b.phone && (
          <div className="flex gap-1">
            <dt>الهاتف:</dt>
            <dd>
              <PhoneText value={b.phone} />
            </dd>
          </div>
        )}
      </dl>
      <p className="text-small">
        <span className="text-muted-foreground">الطلاب النشطون: </span>
        <span className="tabular font-medium">{b.activeEnrollments}</span>
        <span className="mx-2 text-muted-foreground">·</span>
        <span className="text-muted-foreground">الشعب: </span>
        <span className="tabular font-medium">{b.sectionCount}</span>
      </p>
    </li>
  );
}

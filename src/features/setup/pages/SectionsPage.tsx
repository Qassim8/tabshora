import { useMemo, useState } from "react";
import { Link } from "react-router";
import {
  ArchiveIcon,
  CopyPlusIcon,
  DoorOpenIcon,
  LayersIcon,
  ListPlusIcon,
  MoreVerticalIcon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { QueryState } from "@/components/ui/query-state";
import { EmptyState } from "@/components/ui/states";
import { WriteButton } from "@/components/ui/write-button";
import { usePermission } from "@/auth/usePermission";
import {
  useArchiveSection,
  useBranches,
  useDeleteSection,
  useSections,
  useStructure,
} from "@/hooks/queries";
import { useContextWriteAccess } from "@/hooks/useContextWriteAccess";
import { sectionGenderLabels } from "@/shared/labels";
import type { Branch, SectionListItem } from "@/shared/schemas";
import { useAppContext } from "@/stores/appContext";
import {
  AddSectionsSheet,
  CopySectionsSheet,
  SectionSheet,
} from "../forms/SectionSheets";

type Dialog =
  | { kind: "section"; section: SectionListItem | null; gradeId?: string }
  | { kind: "add"; gradeId?: string }
  | { kind: "copy" }
  | { kind: "archive"; section: SectionListItem }
  | { kind: "delete"; section: SectionListItem }
  | null;

export default function SectionsPage() {
  const sections = useSections({ pageSize: 200 });
  const structure = useStructure();
  const branches = useBranches();
  const branchSel = useAppContext((s) => s.branch);
  const academicYearId = useAppContext((s) => s.academicYearId);
  const canCreate = usePermission("create", "academic");
  const canUpdate = usePermission("update", "academic");
  const { canWrite } = useContextWriteAccess();
  const archive = useArchiveSection();
  const remove = useDeleteSection();
  const [dialog, setDialog] = useState<Dialog>(null);
  const close = () => setDialog(null);

  const branchOf = (id: string): Branch | undefined =>
    branches.data?.find((b) => b.id === id);
  const contextBranch =
    branchSel && branchSel !== "all" ? branchOf(branchSel) : undefined;
  const showBranch = branchSel === "all";
  const data = sections.data;
  const items = useMemo(() => data?.items ?? [], [data]);

  const groups = useMemo(() => {
    const m = new Map<string, SectionListItem[]>();
    for (const s of items) m.set(s.gradeId, [...(m.get(s.gradeId) ?? []), s]);
    return [...m.values()].sort(
      (a, b) =>
        (a[0]?.stageOrder ?? 0) - (b[0]?.stageOrder ?? 0) ||
        (a[0]?.gradeOrder ?? 0) - (b[0]?.gradeOrder ?? 0),
    );
  }, [items]);

  const noStructure =
    structure.data !== undefined && structure.data.length === 0;
  const editBranch = (s: SectionListItem) => branchOf(s.branchId);
  const sheetBranch =
    dialog?.kind === "section" && dialog.section
      ? editBranch(dialog.section)
      : contextBranch;

  return (
    <PageContainer>
      <PageHeader
        title="الشعب"
        description="شعب الفرع في العام المحدد، مجمّعة بالصف. الشعبة تنتمي لفرع وعام، وتُبنى على الهيكل الأكاديمي."
        createAction={
          canCreate && !noStructure
            ? {
                label: "شعبة جديدة",
                onClick: () => setDialog({ kind: "section", section: null }),
                needsBranch: true,
              }
            : undefined
        }
        actions={
          canCreate &&
          !noStructure && (
            <>
              <WriteButton
                variant="outline"
                needsBranch
                onClick={() => setDialog({ kind: "add" })}
              >
                <ListPlusIcon />
                إضافة عدة شعب
              </WriteButton>
              <WriteButton
                variant="outline"
                needsBranch
                onClick={() => setDialog({ kind: "copy" })}
              >
                <CopyPlusIcon />
                نسخ من عام سابق
              </WriteButton>
            </>
          )
        }
      />

      {noStructure ? (
        <EmptyState
          icon={<LayersIcon />}
          title="أنشئ المراحل والصفوف أولاً"
          description="الشعب تُبنى على الصفوف، ولا صفوف بعد."
          action={
            <Button asChild>
              <Link to="/academic/structure">فتح المراحل والصفوف</Link>
            </Button>
          }
        />
      ) : (
        <QueryState
          query={sections}
          isEmpty={() => groups.length === 0}
          empty={
            <EmptyState
              icon={<DoorOpenIcon />}
              title="لا توجد شعب في هذا السياق"
              description={
                canCreate
                  ? showBranch
                    ? "اختر فرعاً محدداً من أعلى الصفحة لإضافة الشعب، أو غيّر العام الدراسي."
                    : "أضف الشعب لكل صف، أو انسخها من عام سابق إن وُجد."
                  : "لم تُضف شعب لهذا الفرع في هذا العام بعد."
              }
              action={
                canCreate &&
                !showBranch && (
                  <div className="flex flex-wrap justify-center gap-2">
                    <WriteButton
                      needsBranch
                      onClick={() => setDialog({ kind: "add" })}
                    >
                      <ListPlusIcon />
                      إضافة عدة شعب
                    </WriteButton>
                    <WriteButton
                      variant="outline"
                      needsBranch
                      onClick={() => setDialog({ kind: "copy" })}
                    >
                      <CopyPlusIcon />
                      نسخ من عام سابق
                    </WriteButton>
                  </div>
                )
              }
            />
          }
        >
          {() => (
            <div className="grid grid-cols-1 gap-4">
              {groups.map((rows) => {
                const first = rows[0];
                if (!first) return null;
                return (
                  <section
                    key={first.gradeId}
                    aria-label={first.gradeName}
                    className="grid min-w-0 gap-3 rounded-xl border bg-card p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-lead font-semibold">
                        {first.gradeName}
                        <span className="ms-2 text-small font-normal text-muted-foreground">
                          {first.stageName}
                        </span>
                      </h2>
                      {canCreate && contextBranch && (
                        <WriteButton
                          variant="ghost"
                          size="sm"
                          needsBranch
                          onClick={() =>
                            setDialog({ kind: "add", gradeId: first.gradeId })
                          }
                        >
                          <PlusIcon />
                          شعب أخرى
                        </WriteButton>
                      )}
                    </div>
                    <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                      {rows.map((s) => (
                        <SectionCard
                          key={s.id}
                          section={s}
                          showBranch={showBranch}
                          actions={
                            canUpdate &&
                            canWrite && (
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <IconButton
                                    label={`خيارات الشعبة ${s.name} ${s.gradeName}`}
                                    icon={<MoreVerticalIcon />}
                                    size="icon-sm"
                                    variant="ghost"
                                  />
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuItem
                                    onSelect={() =>
                                      setDialog({ kind: "section", section: s })
                                    }
                                  >
                                    <PencilIcon />
                                    تعديل
                                  </DropdownMenuItem>
                                  {s.activeCount === 0 && (
                                    <DropdownMenuItem
                                      onSelect={() =>
                                        setDialog({
                                          kind: "archive",
                                          section: s,
                                        })
                                      }
                                    >
                                      <ArchiveIcon />
                                      أرشفة
                                    </DropdownMenuItem>
                                  )}
                                  <DropdownMenuItem
                                    onSelect={() =>
                                      setDialog({ kind: "delete", section: s })
                                    }
                                  >
                                    <Trash2Icon />
                                    حذف
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            )
                          }
                        />
                      ))}
                    </ul>
                  </section>
                );
              })}
            </div>
          )}
        </QueryState>
      )}

      {dialog?.kind === "section" && sheetBranch && academicYearId && (
        <SectionSheet
          key={dialog.section?.id ?? "new"}
          branch={sheetBranch}
          academicYearId={academicYearId}
          section={dialog.section}
          siblings={items}
          gradeId={dialog.gradeId}
          open
          onOpenChange={(o) => !o && close()}
        />
      )}
      {dialog?.kind === "add" && contextBranch && academicYearId && (
        <AddSectionsSheet
          branch={contextBranch}
          academicYearId={academicYearId}
          siblings={items}
          gradeId={dialog.gradeId}
          open
          onOpenChange={(o) => !o && close()}
        />
      )}
      {dialog?.kind === "copy" && contextBranch && academicYearId && (
        <CopySectionsSheet
          branch={contextBranch}
          academicYearId={academicYearId}
          open
          onOpenChange={(o) => !o && close()}
        />
      )}

      <ConfirmDialog
        open={dialog?.kind === "archive"}
        onOpenChange={(o) => !o && close()}
        title={
          dialog?.kind === "archive"
            ? `أرشفة الشعبة ${dialog.section.name} (${dialog.section.gradeName})؟`
            : ""
        }
        description="تختفي الشعبة من الاختيارات وتبقى سجلاتها وتسجيلات الطلاب السابقة فيها كما هي. لا تُؤرشف شعبة فيها طلاب فعالون."
        confirmLabel="أرشفة الشعبة"
        tone="destructive"
        onConfirm={async () => {
          if (dialog?.kind !== "archive") return;
          try {
            await archive.mutateAsync(dialog.section.id);
            toast.success("تمت أرشفة الشعبة");
          } catch (e) {
            toast.error(e instanceof Error ? e.message : "تعذّرت الأرشفة");
            throw e;
          }
        }}
      />
      <ConfirmDialog
        open={dialog?.kind === "delete"}
        onOpenChange={(o) => !o && close()}
        title={
          dialog?.kind === "delete"
            ? `حذف الشعبة ${dialog.section.name} (${dialog.section.gradeName})؟`
            : ""
        }
        description="تُحذف نهائياً إن لم يُسجَّل فيها طالب قط. إن كانت لها تسجيلات، أرشفها بدلاً من ذلك."
        confirmLabel="حذف الشعبة"
        tone="destructive"
        onConfirm={async () => {
          if (dialog?.kind !== "delete") return;
          try {
            await remove.mutateAsync(dialog.section.id);
            toast.success("تم حذف الشعبة");
          } catch (e) {
            toast.error(e instanceof Error ? e.message : "تعذّر الحذف");
            throw e;
          }
        }}
      />
    </PageContainer>
  );
}

function SectionCard({
  section: s,
  showBranch,
  actions,
}: {
  section: SectionListItem;
  showBranch: boolean;
  actions: React.ReactNode;
}) {
  const full = s.capacity !== null && s.activeCount >= s.capacity;
  const over = s.capacity !== null && s.activeCount > s.capacity;
  return (
    <li className="flex min-w-0 items-start justify-between gap-2 rounded-lg border bg-background p-3">
      <div className="grid min-w-0 gap-1">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          <span>الشعبة {s.name}</span>
          <Badge variant="neutral">{sectionGenderLabels[s.gender]}</Badge>
        </p>
        <p className="text-small text-muted-foreground">
          الطلاب: <span className="tabular">{s.activeCount}</span>
          {s.capacity !== null && (
            <>
              {" "}
              من <span className="tabular">{s.capacity}</span>
            </>
          )}
          {full && (
            <Badge variant="warning" className="ms-2">
              {over ? "تجاوزت السعة" : "ممتلئة"}
            </Badge>
          )}
        </p>
        {(s.room || showBranch) && (
          <p className="text-small text-muted-foreground">
            {[
              s.room ? `القاعة: ${s.room}` : null,
              showBranch ? s.branchName : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        )}
      </div>
      {actions}
    </li>
  );
}

import { useState } from "react";
import {
  ArchiveIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  LayersIcon,
  MoreVerticalIcon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
  WandSparklesIcon,
} from "lucide-react";
import { toast } from "sonner";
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
import { usePermission } from "@/auth/usePermission";
import { useStructure, useStructureAction } from "@/hooks/queries";
import type { GradeAdminItem, StageAdminItem } from "@/shared/schemas";
import { NameSheet } from "../forms/NameSheet";

type Dialog =
  | { kind: "newStage" }
  | { kind: "renameStage"; stage: StageAdminItem }
  | { kind: "newGrade"; stage: StageAdminItem }
  | { kind: "renameGrade"; grade: GradeAdminItem }
  | { kind: "removeStage"; stage: StageAdminItem }
  | { kind: "removeGrade"; grade: GradeAdminItem }
  | null;

const errorText = (e: unknown, fallback: string) =>
  e instanceof Error ? e.message : fallback;

export default function StructurePage() {
  const structure = useStructure();
  const canCreate = usePermission("create", "academic");
  const canUpdate = usePermission("update", "academic");
  const act = useStructureAction();
  const [dialog, setDialog] = useState<Dialog>(null);
  const close = () => setDialog(null);

  const run = async (
    action: Parameters<typeof act.mutateAsync>[0],
    done: string,
  ) => {
    try {
      await act.mutateAsync(action);
      toast.success(done);
    } catch (e) {
      toast.error(errorText(e, "تعذّر تنفيذ العملية"));
      throw e;
    }
  };

  return (
    <PageContainer>
      <PageHeader
        title="المراحل والصفوف"
        description="هيكل المدرسة الأكاديمي: المراحل وصفوف كل مرحلة بترتيبها. يُشترك فيه كل الفروع، وتُبنى الشعب فوقه."
        createAction={
          canCreate
            ? {
                label: "مرحلة جديدة",
                onClick: () => setDialog({ kind: "newStage" }),
                schoolWide: true,
              }
            : undefined
        }
      />
      <QueryState
        query={structure}
        isEmpty={(list) => list.length === 0}
        empty={
          <EmptyState
            icon={<LayersIcon />}
            title="لا توجد مراحل بعد"
            description={
              canCreate
                ? "ابدأ بالهيكل السعودي المعتاد (ابتدائي ومتوسط وثانوي) وعدّله، أو أضف المراحل والصفوف بنفسك."
                : "لم يُنشأ الهيكل الأكاديمي بعد. اطلب من مالك المدرسة إنشاءه."
            }
            action={
              canCreate && (
                <div className="flex flex-wrap justify-center gap-2">
                  <Button
                    onClick={() =>
                      void run(
                        { type: "template" },
                        "تم إنشاء الهيكل السعودي المعتاد",
                      ).catch(() => undefined)
                    }
                    disabled={act.isPending}
                  >
                    <WandSparklesIcon />
                    إنشاء الهيكل السعودي المعتاد
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => setDialog({ kind: "newStage" })}
                  >
                    <PlusIcon />
                    إضافة مرحلة يدوياً
                  </Button>
                </div>
              )
            }
          />
        }
      >
        {(stages) => (
          <ol className="grid grid-cols-1 gap-4">
            {stages.map((stage, si) => (
              <li
                key={stage.id}
                className="grid min-w-0 gap-3 rounded-xl border bg-card p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-lead font-semibold">{stage.name}</h2>
                  {canUpdate && (
                    <div className="flex items-center gap-1">
                      <IconButton
                        label={`تقديم المرحلة ${stage.name}`}
                        icon={<ArrowUpIcon />}
                        size="icon-sm"
                        variant="ghost"
                        disabled={si === 0 || act.isPending}
                        onClick={() =>
                          void run(
                            {
                              type: "moveStage",
                              id: stage.id,
                              direction: "up",
                            },
                            "تم تغيير الترتيب",
                          ).catch(() => undefined)
                        }
                      />
                      <IconButton
                        label={`تأخير المرحلة ${stage.name}`}
                        icon={<ArrowDownIcon />}
                        size="icon-sm"
                        variant="ghost"
                        disabled={si === stages.length - 1 || act.isPending}
                        onClick={() =>
                          void run(
                            {
                              type: "moveStage",
                              id: stage.id,
                              direction: "down",
                            },
                            "تم تغيير الترتيب",
                          ).catch(() => undefined)
                        }
                      />
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <IconButton
                            label={`خيارات المرحلة ${stage.name}`}
                            icon={<MoreVerticalIcon />}
                            size="icon-sm"
                            variant="ghost"
                          />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onSelect={() =>
                              setDialog({ kind: "renameStage", stage })
                            }
                          >
                            <PencilIcon />
                            إعادة تسمية
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() =>
                              setDialog({ kind: "removeStage", stage })
                            }
                          >
                            {stageUnused(stage) ? (
                              <Trash2Icon />
                            ) : (
                              <ArchiveIcon />
                            )}
                            {stageUnused(stage) ? "حذف" : "أرشفة"}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  )}
                </div>

                {stage.grades.length === 0 ? (
                  <p className="text-small text-muted-foreground">
                    لا صفوف في هذه المرحلة بعد.
                  </p>
                ) : (
                  <ul className="grid divide-y rounded-lg border">
                    {stage.grades.map((g, gi) => (
                      <li
                        key={g.id}
                        className="flex min-w-0 flex-wrap items-center justify-between gap-2 px-3 py-2"
                      >
                        <div className="grid min-w-0 gap-0.5">
                          <span className="font-medium">{g.name}</span>
                          <span className="text-small text-muted-foreground">
                            الشعب:{" "}
                            <span className="tabular">{g.sectionCount}</span>
                            {g.feePlanCount > 0 && (
                              <>
                                {" "}
                                · خطط الرسوم:{" "}
                                <span className="tabular">
                                  {g.feePlanCount}
                                </span>
                              </>
                            )}
                          </span>
                        </div>
                        {canUpdate && (
                          <div className="flex items-center gap-1">
                            <IconButton
                              label={`تقديم الصف ${g.name}`}
                              icon={<ArrowUpIcon />}
                              size="icon-sm"
                              variant="ghost"
                              disabled={gi === 0 || act.isPending}
                              onClick={() =>
                                void run(
                                  {
                                    type: "moveGrade",
                                    id: g.id,
                                    direction: "up",
                                  },
                                  "تم تغيير الترتيب",
                                ).catch(() => undefined)
                              }
                            />
                            <IconButton
                              label={`تأخير الصف ${g.name}`}
                              icon={<ArrowDownIcon />}
                              size="icon-sm"
                              variant="ghost"
                              disabled={
                                gi === stage.grades.length - 1 || act.isPending
                              }
                              onClick={() =>
                                void run(
                                  {
                                    type: "moveGrade",
                                    id: g.id,
                                    direction: "down",
                                  },
                                  "تم تغيير الترتيب",
                                ).catch(() => undefined)
                              }
                            />
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <IconButton
                                  label={`خيارات الصف ${g.name}`}
                                  icon={<MoreVerticalIcon />}
                                  size="icon-sm"
                                  variant="ghost"
                                />
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem
                                  onSelect={() =>
                                    setDialog({ kind: "renameGrade", grade: g })
                                  }
                                >
                                  <PencilIcon />
                                  إعادة تسمية
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onSelect={() =>
                                    setDialog({ kind: "removeGrade", grade: g })
                                  }
                                >
                                  {gradeUnused(g) ? (
                                    <Trash2Icon />
                                  ) : (
                                    <ArchiveIcon />
                                  )}
                                  {gradeUnused(g) ? "حذف" : "أرشفة"}
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}

                {canCreate && (
                  <div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setDialog({ kind: "newGrade", stage })}
                    >
                      <PlusIcon />
                      إضافة صف إلى {stage.name}
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}
      </QueryState>

      {dialog?.kind === "newStage" && (
        <NameSheet
          open
          onOpenChange={(o) => !o && close()}
          title="مرحلة جديدة"
          description="مثل: الابتدائية أو المتوسطة. تُضاف في آخر القائمة ويمكن تحريكها."
          label="اسم المرحلة"
          submitLabel="إضافة المرحلة"
          onSubmit={(name) =>
            run({ type: "createStage", input: { name } }, "تمت إضافة المرحلة")
          }
        />
      )}
      {dialog?.kind === "renameStage" && (
        <NameSheet
          open
          onOpenChange={(o) => !o && close()}
          title={`إعادة تسمية ${dialog.stage.name}`}
          description="الاسم الجديد يظهر في كل مكان. لا تتغير سجلات الطلاب."
          label="اسم المرحلة"
          initial={dialog.stage.name}
          onSubmit={(name) =>
            run(
              { type: "renameStage", id: dialog.stage.id, input: { name } },
              "تم تغيير الاسم",
            )
          }
        />
      )}
      {dialog?.kind === "newGrade" && (
        <NameSheet
          open
          onOpenChange={(o) => !o && close()}
          title={`صف جديد في ${dialog.stage.name}`}
          label="اسم الصف"
          submitLabel="إضافة الصف"
          onSubmit={(name) =>
            run(
              {
                type: "createGrade",
                input: { stageId: dialog.stage.id, name },
              },
              "تمت إضافة الصف",
            )
          }
        />
      )}
      {dialog?.kind === "renameGrade" && (
        <NameSheet
          open
          onOpenChange={(o) => !o && close()}
          title={`إعادة تسمية ${dialog.grade.name}`}
          description="الاسم الجديد يظهر في كل مكان. لا تتغير سجلات الطلاب."
          label="اسم الصف"
          initial={dialog.grade.name}
          onSubmit={(name) =>
            run(
              { type: "renameGrade", id: dialog.grade.id, input: { name } },
              "تم تغيير الاسم",
            )
          }
        />
      )}

      <ConfirmDialog
        open={dialog?.kind === "removeStage"}
        onOpenChange={(o) => !o && close()}
        title={
          dialog?.kind === "removeStage"
            ? `${stageUnused(dialog.stage) ? "حذف" : "أرشفة"} ${dialog.stage.name}؟`
            : ""
        }
        description={
          dialog?.kind === "removeStage"
            ? stageUnused(dialog.stage)
              ? "المرحلة بلا صفوف، فتُحذف نهائياً."
              : "تُؤرشف المرحلة وصفوفها: تختفي من الاختيارات وتبقى سجلات الطلاب كما هي."
            : undefined
        }
        confirmLabel={
          dialog?.kind === "removeStage" && stageUnused(dialog.stage)
            ? "حذف المرحلة"
            : "أرشفة المرحلة"
        }
        tone="destructive"
        onConfirm={async () => {
          if (dialog?.kind !== "removeStage") return;
          const { stage } = dialog;
          await run(
            {
              type: stageUnused(stage) ? "deleteStage" : "archiveStage",
              id: stage.id,
            },
            stageUnused(stage) ? "تم حذف المرحلة" : "تمت أرشفة المرحلة",
          );
        }}
      />
      <ConfirmDialog
        open={dialog?.kind === "removeGrade"}
        onOpenChange={(o) => !o && close()}
        title={
          dialog?.kind === "removeGrade"
            ? `${gradeUnused(dialog.grade) ? "حذف" : "أرشفة"} ${dialog.grade.name}؟`
            : ""
        }
        description={
          dialog?.kind === "removeGrade"
            ? gradeUnused(dialog.grade)
              ? "لا شعب ولا خطط رسوم على هذا الصف، فيُحذف نهائياً."
              : "يُؤرشف الصف: يختفي من الاختيارات وتبقى شعبه وسجلاته."
            : undefined
        }
        confirmLabel={
          dialog?.kind === "removeGrade" && gradeUnused(dialog.grade)
            ? "حذف الصف"
            : "أرشفة الصف"
        }
        tone="destructive"
        onConfirm={async () => {
          if (dialog?.kind !== "removeGrade") return;
          const { grade } = dialog;
          await run(
            {
              type: gradeUnused(grade) ? "deleteGrade" : "archiveGrade",
              id: grade.id,
            },
            gradeUnused(grade) ? "تم حذف الصف" : "تمت أرشفة الصف",
          );
        }}
      />
    </PageContainer>
  );
}

const gradeUnused = (g: GradeAdminItem) =>
  g.sectionCount === 0 && g.feePlanCount === 0;
const stageUnused = (s: StageAdminItem) => s.grades.length === 0;

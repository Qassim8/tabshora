import { useState } from "react";
import {
  ArchiveIcon,
  CalendarCheckIcon,
  CalendarRangeIcon,
  MoreVerticalIcon,
  PencilIcon,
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
import { usePermission } from "@/auth/usePermission";
import {
  useAcademicYears,
  useArchiveYear,
  useSetCurrentYear,
  useTerms,
} from "@/hooks/queries";
import { formatDateAr } from "@/shared/dates";
import type { AcademicYear, Term } from "@/shared/schemas";
import { YearSheet } from "../forms/YearSheet";

type Editing = { year: AcademicYear | null } | null;

export default function AcademicYearsPage() {
  const years = useAcademicYears();
  const terms = useTerms();
  const canCreate = usePermission("create", "academic");
  const canUpdate = usePermission("update", "academic");
  const setCurrent = useSetCurrentYear();
  const archive = useArchiveYear();
  const [editing, setEditing] = useState<Editing>(null);
  const [making, setMaking] = useState<AcademicYear | null>(null);
  const [archiving, setArchiving] = useState<AcademicYear | null>(null);

  return (
    <PageContainer>
      <PageHeader
        title="الأعوام الدراسية"
        description="عام واحد فقط هو الحالي. العام المؤرشف للقراءة فقط وتبقى بياناته كما هي."
        createAction={
          canCreate
            ? {
                label: "عام جديد",
                onClick: () => setEditing({ year: null }),
                schoolWide: true,
              }
            : undefined
        }
      />
      <QueryState
        query={years}
        isEmpty={(list) => list.length === 0}
        empty={
          <EmptyState
            icon={<CalendarRangeIcon />}
            title="لا يوجد عام دراسي بعد"
            description={
              canCreate
                ? "أنشئ العام الدراسي الأول بتاريخيه، فيصير عاماً حالياً ويُفتح باقي النظام."
                : "لم يُنشأ عام دراسي بعد. اطلب من مالك المدرسة إنشاءه."
            }
            action={
              canCreate && (
                <Button onClick={() => setEditing({ year: null })}>
                  إنشاء العام الدراسي
                </Button>
              )
            }
          />
        }
      >
        {(list) => (
          <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {list.map((y) => (
              <YearCard
                key={y.id}
                year={y}
                terms={(terms.data ?? []).filter(
                  (t) => t.academicYearId === y.id,
                )}
                actions={
                  canUpdate &&
                  y.archivedAt === null && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <IconButton
                          label={`خيارات العام ${y.name}`}
                          icon={<MoreVerticalIcon />}
                        />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          onSelect={() => setEditing({ year: y })}
                        >
                          <PencilIcon />
                          تعديل
                        </DropdownMenuItem>
                        {!y.isCurrent && (
                          <>
                            <DropdownMenuItem onSelect={() => setMaking(y)}>
                              <CalendarCheckIcon />
                              تعيين كعام حالي
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => setArchiving(y)}>
                              <ArchiveIcon />
                              أرشفة
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )
                }
              />
            ))}
          </ul>
        )}
      </QueryState>

      {editing && (
        <YearSheet
          key={editing.year?.id ?? "new"}
          year={editing.year}
          open
          onOpenChange={(open) => !open && setEditing(null)}
        />
      )}

      <ConfirmDialog
        open={making !== null}
        onOpenChange={(open) => !open && setMaking(null)}
        title={`تعيين ${making?.name ?? ""} عاماً حالياً؟`}
        description={
          <>
            يصير هذا العام هو الافتراضي لكل المستخدمين في الشاشات والتقارير،
            ويحل محل العام الحالي
            {years.data?.find((y) => y.isCurrent)
              ? ` «${years.data.find((y) => y.isCurrent)?.name}»`
              : ""}
            . لا يتغير أي سجل في الأعوام الأخرى، ويبقى العام السابق متاحاً
            للاختيار من أعلى الصفحة.
          </>
        }
        confirmLabel="تعيين كعام حالي"
        onConfirm={async () => {
          if (!making) return;
          try {
            await setCurrent.mutateAsync(making.id);
            toast.success(`العام الحالي الآن ${making.name}`);
          } catch (e) {
            toast.error(e instanceof Error ? e.message : "تعذّر التعيين");
            throw e;
          }
        }}
      />
      <ConfirmDialog
        open={archiving !== null}
        onOpenChange={(open) => !open && setArchiving(null)}
        title={`أرشفة العام ${archiving?.name ?? ""}؟`}
        description="يصير العام للقراءة فقط: لا تُضاف فيه تسجيلات ولا تُعدَّل شعبه. بياناته وتقاريره تبقى كما هي."
        confirmLabel="أرشفة العام"
        tone="destructive"
        onConfirm={async () => {
          if (!archiving) return;
          try {
            await archive.mutateAsync(archiving.id);
            toast.success(`تمت أرشفة العام ${archiving.name}`);
          } catch (e) {
            toast.error(e instanceof Error ? e.message : "تعذّرت الأرشفة");
            throw e;
          }
        }}
      />
    </PageContainer>
  );
}

function YearCard({
  year: y,
  terms,
  actions,
}: {
  year: AcademicYear;
  terms: Term[];
  actions: React.ReactNode;
}) {
  return (
    <li className="grid content-start gap-3 rounded-xl border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="grid min-w-0 gap-1">
          <h2 className="flex flex-wrap items-center gap-2 text-lead font-semibold">
            <span className="tabular">{y.name}</span>
            {y.isCurrent && <Badge variant="success">العام الحالي</Badge>}
            {y.archivedAt && (
              <Badge variant="neutral">مؤرشف · للقراءة فقط</Badge>
            )}
          </h2>
          <p className="text-small text-muted-foreground">
            من {formatDateAr(y.startDate)} إلى {formatDateAr(y.endDate)}
          </p>
        </div>
        {actions}
      </div>
      {terms.length > 0 ? (
        <ul className="grid gap-1 border-t pt-3 text-small">
          {terms.map((t) => (
            <li
              key={t.id}
              className="flex flex-wrap justify-between gap-x-3 gap-y-0.5"
            >
              <span className="font-medium">{t.name}</span>
              <span className="text-muted-foreground">
                {formatDateAr(t.startDate)} – {formatDateAr(t.endDate)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="border-t pt-3 text-small text-muted-foreground">
          بلا فترات دراسية.
        </p>
      )}
    </li>
  );
}

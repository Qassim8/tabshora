import { PageContainer } from "@/components/ui/page-container";
import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { CheckIcon, DownloadIcon, PencilIcon, XIcon } from "lucide-react";
import { toast } from "sonner";
import { usePermission } from "@/auth/usePermission";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { PageSection } from "@/components/ui/page-section";
import { QueryState } from "@/components/ui/query-state";
import { EmptyState } from "@/components/ui/states";
import { useExportIdentity, useIdentityReport } from "@/hooks/queries";
import { useToday } from "@/hooks/useToday";
import { excelFileName, exportToExcel } from "@/lib/excel";
import { EXPIRY_WARNING_DAYS } from "@/shared/identity";
import { identityFieldLabels } from "@/shared/labels";
import {
  IDENTITY_FIELDS,
  type Id,
  type IdentityReportRow,
  type SectionCompleteness,
} from "@/shared/schemas";
import { cn } from "@/lib/utils";
import { CompletenessMeter, ExpiryBadge } from "../components/IdentityBits";
import { IdentityFilterBar } from "../components/IdentityFilterBar";
import { PersonAvatar } from "../components/PersonAvatar";
import { identityExportColumns } from "../export/identityColumns";
import { IdentitySheet } from "../forms/IdentitySheet";
import { useIdentityFilters } from "../hooks/useIdentityFilters";

const classLabel = (r: IdentityReportRow) =>
  r.gradeName && r.sectionName ? `${r.gradeName} - ${r.sectionName}` : "—";

function FieldMark({ ok, label }: { ok: boolean; label: string }) {
  return ok ? (
    <span className="inline-flex text-success">
      <CheckIcon aria-hidden className="size-4" />
      <span className="sr-only">{label}: مكتمل</span>
    </span>
  ) : (
    <span className="inline-flex text-destructive">
      <XIcon aria-hidden className="size-4" />
      <span className="sr-only">{label}: ناقص</span>
    </span>
  );
}

function SectionProgress({
  sections,
  activeId,
  onPick,
}: {
  sections: SectionCompleteness[];
  activeId: Id | null;
  onPick: (id: Id | null) => void;
}) {
  if (sections.length === 0) return null;
  return (
    <PageSection
      title="اكتمال الشعب"
      description="نسبة الحقول المعبّأة من مجموع الحقول المطلوبة لطلاب كل شعبة. اضغط شعبة لتصفية الجدول."
    >
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {sections.map((s) => {
          const active = s.sectionId === activeId;
          return (
            <li key={s.sectionId}>
              <button
                type="button"
                aria-pressed={active}
                onClick={() => onPick(active ? null : s.sectionId)}
                className={cn(
                  "grid w-full gap-1.5 rounded-lg border p-3 text-start transition-colors hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
                  active && "border-primary bg-primary-subtle",
                )}
              >
                <span className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-small font-medium">
                    {s.gradeName} - {s.sectionName}
                  </span>
                  <span className="tabular text-small font-semibold">
                    {s.percent}%
                  </span>
                </span>
                <span
                  role="progressbar"
                  aria-label={`اكتمال ${s.gradeName} - ${s.sectionName}`}
                  aria-valuenow={s.percent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="h-1.5 overflow-hidden rounded-full bg-muted"
                >
                  <span
                    className={cn(
                      "block h-full",
                      s.percent === 100 ? "bg-success" : "bg-primary",
                    )}
                    style={{ width: `${s.percent}%` }}
                  />
                </span>
                <span className="text-caption text-muted-foreground">
                  {s.students} طالباً
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </PageSection>
  );
}

export default function IdentityCompletenessPage() {
  const { filters, update, clear, activeCount, isFiltered } =
    useIdentityFilters();
  const canEdit = usePermission("update", "student_identity");
  const canExport = usePermission("export", "student_identity");
  const today = useToday();

  const params = {
    page: filters.page,
    pageSize: filters.pageSize,
    search: filters.q || undefined,
    stageId: filters.stageId ?? undefined,
    gradeId: filters.gradeId ?? undefined,
    sectionId: filters.sectionId ?? undefined,
    missing: filters.missing ?? undefined,
    alerts: filters.alerts ?? undefined,
  };
  const report = useIdentityReport(params);
  const exporter = useExportIdentity();

  // Quick edit: the queue is the not-yet-complete students at the moment the
  // first one was opened, so "save and next" is not disturbed by the table
  // refreshing underneath.
  const [editing, setEditing] = useState<Id | null>(null);
  const [queue, setQueue] = useState<Id[]>([]);
  const incompleteIds = report.data?.incompleteIds;
  const openEditor = useCallback(
    (id: Id) => {
      setQueue(incompleteIds ?? []);
      setEditing(id);
    },
    [incompleteIds],
  );
  const nextAfter = (id: Id): Id | null => {
    const i = queue.indexOf(id);
    return i >= 0 ? (queue[i + 1] ?? null) : null;
  };
  const hasNext = editing !== null && nextAfter(editing) !== null;

  const columns = useMemo<ColumnDef<IdentityReportRow>[]>(
    () => [
      {
        id: "student",
        header: "الطالب",
        enableHiding: false,
        enableSorting: false,
        meta: { className: "min-w-52" },
        cell: ({ row }) => (
          <Link
            to={`/students/${row.original.studentId}?tab=identity`}
            className="flex items-center gap-3 rounded-sm font-medium hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <PersonAvatar
              name={row.original.fullName}
              photoAttachmentId={row.original.photoAttachmentId}
              size="sm"
            />
            <span className="grid">
              {row.original.fullName}
              <span className="tabular text-caption font-normal text-muted-foreground">
                {row.original.studentNumber}
              </span>
            </span>
          </Link>
        ),
      },
      {
        id: "class",
        header: "الصف والشعبة",
        enableSorting: false,
        meta: { className: "min-w-40" },
        cell: ({ row }) => classLabel(row.original),
      },
      {
        id: "completeness",
        header: "الاكتمال",
        enableSorting: false,
        meta: { className: "min-w-44" },
        cell: ({ row }) => (
          <span className="flex items-center gap-2">
            <CompletenessMeter
              filled={row.original.filled}
              total={row.original.total}
            />
            {canEdit && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => openEditor(row.original.studentId)}
              >
                <PencilIcon />
                {row.original.filled < row.original.total ? "إكمال" : "تعديل"}
              </Button>
            )}
          </span>
        ),
      },
      {
        id: "expiry",
        header: "انتهاء الوثيقة",
        enableSorting: false,
        cell: ({ row }) => (
          <ExpiryBadge
            state={row.original.expiry}
            daysLeft={row.original.daysLeft}
          />
        ),
      },
      ...IDENTITY_FIELDS.map((f): ColumnDef<IdentityReportRow> => ({
        id: f,
        header: identityFieldLabels[f],
        enableSorting: false,
        meta: {
          label: identityFieldLabels[f],
          className: "text-center whitespace-nowrap",
        },
        cell: ({ row }) => (
          <FieldMark
            ok={row.original.fields[f]}
            label={identityFieldLabels[f]}
          />
        ),
      })),
    ],
    [canEdit, openEditor],
  );

  const exportNow = async () => {
    try {
      const rows = await exporter.mutateAsync({
        stageId: params.stageId,
        gradeId: params.gradeId,
        sectionId: params.sectionId,
        missing: params.missing,
        alerts: params.alerts,
      });
      await exportToExcel(excelFileName("بيانات-الهوية", today), {
        name: "بيانات الهوية",
        columns: identityExportColumns,
        rows,
      });
      toast.success(`تم تصدير بيانات ${rows.length} طالباً`, {
        description: "سُجّلت عملية التصدير في سجل العمليات.",
      });
    } catch (e) {
      toast.error("تعذّر التصدير", {
        description: e instanceof Error ? e.message : undefined,
      });
    }
  };

  return (
    <PageContainer>
      <PageHeader
        title="اكتمال بيانات الهوية"
        description="أي الطلاب ينقصهم شيء من بيانات الهوية، وأي وثائق انتهت أو قاربت على الانتهاء."
        breadcrumb={[
          { label: "قائمة الطلاب", to: "/students" },
          { label: "اكتمال بيانات الهوية" },
        ]}
        actions={
          canExport ? (
            <Button
              variant="outline"
              onClick={() => void exportNow()}
              disabled={exporter.isPending}
            >
              <DownloadIcon />
              {exporter.isPending ? "جارٍ التصدير…" : "تصدير إلى Excel"}
            </Button>
          ) : undefined
        }
      />

      <QueryState query={report}>
        {(data) => (
          <>
            {(data.alerts.expired > 0 || data.alerts.expiring > 0) && (
              <Notice
                tone="warning"
                title="وثائق تحتاج تجديداً"
                actions={
                  <>
                    {data.alerts.expired > 0 && (
                      <Button
                        size="sm"
                        variant={
                          filters.alerts === "expired" ? "secondary" : "outline"
                        }
                        aria-pressed={filters.alerts === "expired"}
                        onClick={() =>
                          update({
                            alerts:
                              filters.alerts === "expired" ? null : "expired",
                          })
                        }
                      >
                        عرض المنتهية ({data.alerts.expired})
                      </Button>
                    )}
                    {data.alerts.expiring > 0 && (
                      <Button
                        size="sm"
                        variant={
                          filters.alerts === "expiring"
                            ? "secondary"
                            : "outline"
                        }
                        aria-pressed={filters.alerts === "expiring"}
                        onClick={() =>
                          update({
                            alerts:
                              filters.alerts === "expiring" ? null : "expiring",
                          })
                        }
                      >
                        عرض القريبة من الانتهاء ({data.alerts.expiring})
                      </Button>
                    )}
                  </>
                }
              >
                <p>
                  {data.alerts.expired} وثيقة منتهية، و{data.alerts.expiring}{" "}
                  تنتهي خلال {EXPIRY_WARNING_DAYS} يوماً (بتاريخ الفرع).
                </p>
              </Notice>
            )}
            <SectionProgress
              sections={data.sections}
              activeId={filters.sectionId}
              onPick={(sectionId) => update({ sectionId })}
            />
          </>
        )}
      </QueryState>

      <div className="grid gap-3">
        <IdentityFilterBar
          filters={filters}
          onChange={update}
          onClear={clear}
          activeCount={activeCount}
        />
        <QueryState query={report}>
          {(data) => (
            <DataTable
              caption="اكتمال بيانات الهوية"
              columns={columns}
              data={data.rows}
              getRowId={(r) => r.studentId}
              onPageChange={(page) => update({ page })}
              onPageSizeChange={(pageSize) => update({ pageSize })}
              enableColumnHiding
              isFetching={report.isFetching}
              rowActions={(r) =>
                canEdit
                  ? [
                      {
                        label: "إكمال البيانات",
                        icon: <PencilIcon />,
                        onSelect: () => openEditor(r.studentId),
                      },
                    ]
                  : []
              }
              empty={
                <EmptyState
                  title={
                    isFiltered
                      ? "لا يوجد طلاب مطابقون"
                      : "لا يوجد طلاب في هذا الفرع والعام"
                  }
                  description={
                    isFiltered ? "غيّر التصفية أو كلمة البحث." : undefined
                  }
                  action={
                    isFiltered ? (
                      <Button variant="outline" size="sm" onClick={clear}>
                        مسح التصفية
                      </Button>
                    ) : undefined
                  }
                />
              }
              renderMobileCard={(r, actions) => (
                <div className="grid gap-3 rounded-xl border bg-card p-4">
                  <div className="flex items-start justify-between gap-2">
                    <Link
                      to={`/students/${r.studentId}?tab=identity`}
                      className="flex min-w-0 items-center gap-3 rounded-sm focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                    >
                      <PersonAvatar
                        name={r.fullName}
                        photoAttachmentId={r.photoAttachmentId}
                      />
                      <span className="grid min-w-0">
                        <span className="truncate font-medium">
                          {r.fullName}
                        </span>
                        <span className="text-caption text-muted-foreground">
                          <span className="tabular">{r.studentNumber}</span>
                          {" · "}
                          {classLabel(r)}
                        </span>
                      </span>
                    </Link>
                    {actions}
                  </div>
                  <CompletenessMeter filled={r.filled} total={r.total} />
                  {r.filled < r.total && (
                    <p className="text-small text-muted-foreground">
                      ينقص:{" "}
                      {IDENTITY_FIELDS.filter((f) => !r.fields[f])
                        .map((f) => identityFieldLabels[f])
                        .join("، ")}
                    </p>
                  )}
                  <ExpiryBadge state={r.expiry} daysLeft={r.daysLeft} />
                </div>
              )}
            />
          )}
        </QueryState>
      </div>

      {canEdit && (
        <IdentitySheet
          studentId={editing}
          onOpenChange={(open) => !open && setEditing(null)}
          submitLabel={hasNext ? "حفظ والتالي" : "حفظ"}
          onSaved={(id) => setEditing(nextAfter(id))}
        />
      )}
    </PageContainer>
  );
}
